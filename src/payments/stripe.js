// Stripe TEST-MODE adapter (ORCH-owned). Never throws; never logs secrets.
const API = 'https://api.stripe.com/v1/payment_intents';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function stripeMode() {
  const k = process.env.STRIPE_SECRET_KEY || '';
  return k.startsWith('sk_test_') ? 'test' : 'off';
}

async function post(url, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

export async function runOne(item) {
  const base = { label: item.label, kind: item.kind, pm: item.pm, amountEur: item.amountEur, id: null, detail: '' };
  if (stripeMode() !== 'test') return { ...base, status: 'skipped', detail: 'simulated (no Stripe test key)' };
  const params = {
    amount: String(Math.round(item.amountEur * 100)),
    currency: 'eur',
    payment_method: item.pm,
    confirm: 'true',
    'automatic_payment_methods[enabled]': 'true',
    'automatic_payment_methods[allow_redirects]': 'never',
    description: `House Edge demo: ${item.label}`,
    'metadata[house_edge_kind]': item.kind,
  };
  if (item.captureMethod === 'manual') params.capture_method = 'manual';
  try {
    const { status, body } = await post(API, params);
    if (status >= 200 && status < 300) {
      if (body.status === 'requires_capture') {
        // demo hold: authorised, never captured; release it immediately
        const c = await post(`${API}/${body.id}/cancel`, {}).catch(() => ({ status: 0 }));
        if (c.status < 200 || c.status >= 300)
          return { ...base, id: body.id, status: 'error', detail: 'held, but release (cancel) failed' };
        return { ...base, id: body.id, status: 'requires_capture', detail: 'authorised & held, then released' };
      }
      return { ...base, id: body.id, status: body.status === 'succeeded' ? 'succeeded' : 'error', detail: body.status };
    }
    const err = body.error || {};
    if (status >= 500) return { ...base, status: 'error', detail: `http_${status}` };
    const code = err.decline_code || err.code || `http_${status}`;
    const pi = err.payment_intent?.id || null;
    if (/fraud|highest_risk|radar|blocked/i.test(code + ' ' + (err.message || '')) || item.pm === 'pm_card_radarBlock')
      return { ...base, id: pi, status: 'blocked', detail: code };
    if (err.type === 'card_error') return { ...base, id: pi, status: 'declined', detail: code };
    return { ...base, id: pi, status: 'error', detail: code };
  } catch (e) {
    return { ...base, status: 'error', detail: e.name === 'TimeoutError' ? 'timeout' : 'network_error' };
  }
}

export async function runPaymentSample(items = []) {
  const out = [];
  for (const [i, item] of items.slice(0, 8).entries()) {
    if (i > 0 && stripeMode() === 'test') await sleep(400);
    out.push(await runOne(item));
  }
  return out;
}
