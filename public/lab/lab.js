const byId = (id) => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const eur = new Intl.NumberFormat('en-IE', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
});
const percent = new Intl.NumberFormat('en-IE', {
  style: 'percent', maximumFractionDigits: 1,
});
const signals = {
  betCount: 'Bet vs count',
  accuracy: 'Accuracy',
  timing: 'Timing',
  fastCashout: 'Fast cash-out',
  payoutBank: 'Bank mismatch',
};
const weights = Object.entries(signals).map(([key, label]) => {
  const row = document.createElement('div');
  row.className = 'weight';
  const name = document.createElement('dt');
  name.textContent = label;
  const input = document.createElement('input');
  input.type = 'range'; input.min = '0'; input.max = '1'; input.step = '0.01'; input.value = '0';
  input.setAttribute('aria-label', label);
  const value = document.createElement('dd');
  value.textContent = '—';
  row.append(name, input, value);
  byId('weights').append(row);
  return { key, input, value };
});
const figures = [
  { node: byId('caught'), key: 'caughtPct', format: (value) => percent.format(value / 100) },
  { node: byId('false-alarms'), key: 'falsePosPct', format: (value) => percent.format(value / 100) },
  { node: byId('exposure'), key: 'exposureEur', format: eur.format },
];

const feed = byId('feed');
const dataStatus = byId('data-status');
const sensitivity = byId('sensitivity');
const sensitivityValue = byId('sensitivity-value');
const sensitivityStatus = byId('sensitivity-status');
const autotune = byId('autotune');
const autotuneStatus = byId('autotune-status');
const roundLimit = 40;
const cadence = 1500;
let rounds = [];
let demoTimer;
let mode = 'connecting';
let liveSensitivity;
let autoTuneOn;
let editingSensitivity = false;
let savingSensitivity = false;
let savingAutotune = false;
let configRevision = 0;

function animateFigure(figure, target) {
  cancelAnimationFrame(figure.frame);
  const from = figure.current ?? target;
  if (reducedMotion.matches || from === target) {
    figure.current = target;
    figure.node.textContent = figure.format(target);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const progress = Math.min(1, (now - start) / 550);
    figure.current = from + (target - from) * (1 - (1 - progress) ** 3);
    figure.node.textContent = figure.format(figure.current);
    if (progress < 1) figure.frame = requestAnimationFrame(tick);
  }
  figure.frame = requestAnimationFrame(tick);
}

function seriesPath(key) {
  const step = 640 / Math.max(1, rounds.length - 1);
  const points = rounds.map((round, index) => {
    const value = Math.max(0, Math.min(100, round[key]));
    return [index * step, 124 - value * 1.2];
  });
  const [[firstX, firstY]] = points;
  if (points.length === 1) return `M ${firstX} ${firstY} h 0.1`;

  let path = `M ${firstX} ${firstY}`;
  for (let index = 1; index < points.length; index += 1) {
    const [previousX, previousY] = points[index - 1];
    const [x, y] = points[index];
    const midX = (previousX + x) / 2;
    path += ` C ${midX} ${previousY}, ${midX} ${y}, ${x} ${y}`;
  }
  return path;
}

function renderLatest(round) {
  for (const figure of figures) animateFigure(figure, round[figure.key]);
  if (!weightDirty) {
    for (const { key, input, value } of weights) {
      const v = Number(round.weights?.[key] ?? 0);
      input.value = v;
      value.textContent = v.toFixed(2);
    }
  }
  byId('caught-line').setAttribute('d', seriesPath('caughtPct'));
  byId('false-line').setAttribute('d', seriesPath('falsePosPct'));
  const first = rounds[0].round;
  byId('round-range').textContent = first === round.round
    ? `Round ${first}`
    : `Rounds ${first}–${round.round}`;
  const ticker = byId('round-ticker');
  const label = `Round ${round.round}`;
  if (ticker && ticker.dataset.round !== String(round.round)) {
    ticker.dataset.round = String(round.round);
    ticker.textContent = label;
    ticker.classList.remove('pulse');
    void ticker.offsetWidth;
    ticker.classList.add('pulse');
  }
}

function isStale(text) {
  return /^\s*No improvement found/i.test(text || '');
}
function addFeedItem(round, animate) {
  const text = round.change || '';
  const head = feed.firstElementChild;
  if (isStale(text) && head && isStale(head.dataset.base)) {
    const n = Number(head.dataset.n || 1) + 1;
    head.dataset.n = String(n);
    head.textContent = `${head.dataset.base} (×${n})`;
    return;
  }
  const item = document.createElement('li');
  item.dataset.base = text;
  item.dataset.n = '1';
  item.textContent = text;
  if (animate) item.className = 'enter';
  feed.prepend(item);
  if (feed.children.length > 8) feed.lastElementChild.remove();
  byId('feed-empty').hidden = true;
}

function replaceRounds(history) {
  rounds = history.slice(-roundLimit);
  feed.replaceChildren();
  byId('feed-empty').hidden = rounds.length > 0;
  for (const round of rounds.slice(-8)) addFeedItem(round, false);
  if (rounds.length) {
    renderLatest(rounds.at(-1));
    return;
  }
  for (const figure of figures) {
    cancelAnimationFrame(figure.frame);
    figure.current = undefined;
    figure.node.textContent = '—';
  }
  for (const { input, value } of weights) {
    if (!weightDirty) input.value = 0;
    value.textContent = '—';
  }
  byId('caught-line').removeAttribute('d');
  byId('false-line').removeAttribute('d');
  byId('round-range').textContent = '';
}

function addRound(round) {
  const last = rounds.at(-1);
  if (last && (round.seed !== last.seed || (round.round === 0 && last.round > 0))) {
    replaceRounds([]);
  } else if (last && round.round <= last.round) {
    return;
  }
  rounds.push(round);
  if (rounds.length > roundLimit) rounds.shift();
  addFeedItem(round, true);
  renderLatest(round);
}

function demoRound(round) {
  const progress = 1 - Math.exp(-round / 12);
  const changes = [
    'The detector set a baseline for the first round.',
    'Bots bet bigger when the count rose, so the detector leaned more on bet size.',
    'Bots varied their reaction times, so the detector gave timing less weight.',
    'Bots made more mistakes, so the detector leaned less on perfect play.',
    'Bots waited longer to cash out, so the detector leaned more on bank mismatch.',
    'No improvement found. The detector kept the current rules.',
  ];
  return {
    round,
    seed: 15,
    caughtPct: 40 + 50 * progress + Math.sin(round) * progress * 0.6,
    falsePosPct: 1 + Math.sin(round / 2) * 0.15,
    exposureEur: Math.round(12000 - 10100 * progress),
    weights: {
      betCount: 0.55 + 0.29 * progress,
      accuracy: 0.62 - 0.12 * progress,
      timing: 0.76 - 0.24 * progress,
      fastCashout: 0.2 - 0.04 * progress,
      payoutBank: 0.35 + 0.18 * progress,
    },
    sensitivity: 0.5 + 0.14 * progress,
    attackers: [
      { type: 'card_counter', caught: true, adapted: null },
      { type: 'bet_ramp', caught: round > 2, adapted: round > 2 ? 'Reduced bet ramp' : null },
      { type: 'jitter_timing', caught: round > 5, adapted: round > 5 ? 'Varied reaction times' : null },
      { type: 'humanlike', caught: round > 8, adapted: round > 8 ? 'Made more mistakes' : null },
      { type: 'fast_cashout', caught: round > 12, adapted: round > 12 ? 'Waited longer to cash out' : null },
    ],
    change: changes[round === 0 ? 0 : 1 + (round - 1) % (changes.length - 1)],
  };
}

async function request(path, patch) {
  const options = { cache: 'no-store', signal: AbortSignal.timeout(4000) };
  if (patch) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(patch);
  }
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function showSensitivity(value) {
  if (!Number.isFinite(value)) return;
  liveSensitivity = value;
  if (editingSensitivity || savingSensitivity) return;
  sensitivity.value = value;
  sensitivityValue.value = value.toFixed(2);
}

async function readConfig() {
  const revision = configRevision;
  try {
    const config = await request('/api/detector/config');
    if (revision !== configRevision || savingSensitivity) return;
    if (!Number.isFinite(config.sensitivity)) throw new Error('Invalid sensitivity');
    showSensitivity(config.sensitivity);
    sensitivity.disabled = false;
    sensitivityStatus.textContent = '';
  } catch {
    if (revision !== configRevision || savingSensitivity) return;
    sensitivityStatus.textContent = 'Sensitivity API unavailable.';
  }
}

sensitivity.addEventListener('input', () => {
  editingSensitivity = true;
  sensitivityValue.value = Number(sensitivity.value).toFixed(2);
});
sensitivity.addEventListener('change', async () => {
  editingSensitivity = false;
  savingSensitivity = true;
  configRevision += 1;
  sensitivity.disabled = true;
  sensitivityStatus.textContent = 'Saving…';
  let message = '';
  try {
    const config = await request('/api/detector/config', { sensitivity: Number(sensitivity.value) });
    if (!Number.isFinite(config.sensitivity)) throw new Error('Invalid sensitivity');
    liveSensitivity = config.sensitivity;
  } catch {
    message = 'Could not save sensitivity. Try again.';
  } finally {
    savingSensitivity = false;
    sensitivity.disabled = false;
    showSensitivity(liveSensitivity);
    sensitivityStatus.textContent = message;
  }
});

autotune.addEventListener('change', async () => {
  savingAutotune = true;
  autotune.disabled = true;
  autotuneStatus.textContent = 'Saving…';
  try {
    const result = await request('/api/lab/autotune', { on: autotune.checked });
    if (!result.ok || typeof result.autoTune !== 'boolean') throw new Error('Invalid auto-tune response');
    autoTuneOn = result.autoTune;
    autotuneStatus.textContent = '';
  } catch {
    autotuneStatus.textContent = 'Could not save auto-tune. Try again.';
  } finally {
    savingAutotune = false;
    autotune.checked = autoTuneOn;
    autotune.disabled = false;
  }
});

function connectStream(running) {
  const stream = new EventSource('/api/stream');
  let connected = false;
  let receivedRound = false;
  const updateStatus = () => {
    dataStatus.textContent = !connected ? 'Reconnecting…' : running ? 'Live data' : 'Lab paused';
  };
  stream.onopen = () => {
    connected = true;
    updateStatus();
    void readConfig();
  };
  stream.onerror = () => {
    connected = false;
    updateStatus();
  };
  stream.onmessage = ({ data }) => {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (event.type === 'lab_round') {
      receivedRound = true;
      running = true;
      updateStatus();
      addRound(event.data);
    }
    if (event.type === 'detector_config' && Number.isFinite(event.data?.config?.sensitivity)) {
      configRevision += 1;
      showSensitivity(event.data.config.sensitivity);
      if (!savingSensitivity) {
        sensitivity.disabled = false;
        sensitivityStatus.textContent = '';
      }
    }
  };
  return () => receivedRound;
}

async function discoverLab() {
  let state;
  try {
    state = await request('/api/lab/state');
  } catch (error) {
    if (error.message === '404' && mode !== 'demo') {
      mode = 'demo';
      dataStatus.textContent = 'Demo data';
      autotuneStatus.textContent = 'Auto-tune API unavailable.';
      let round = 0;
      addRound(demoRound(round));
      demoTimer = setInterval(() => addRound(demoRound(++round)), cadence);
    } else if (mode === 'connecting') {
      dataStatus.textContent = 'Waiting for Lab…';
    }
    setTimeout(discoverLab, 3000);
    return;
  }

  mode = 'live';
  clearInterval(demoTimer);
  replaceRounds(state.last ? [state.last] : []);
  dataStatus.textContent = state.running ? 'Live data' : 'Lab paused';
  autoTuneOn = state.autoTune;
  autotune.checked = autoTuneOn;
  autotune.disabled = false;
  autotuneStatus.textContent = '';
  const receivedRound = connectStream(state.running);
  try {
    const history = await request(`/api/lab/history?limit=${roundLimit}`);
    if (receivedRound() || !history.rounds.length) return;
    const latest = history.rounds.at(-1);
    if (!state.last || latest.seed !== state.last.seed || latest.round >= state.last.round) {
      replaceRounds(history.rounds);
    }
  } catch {
    // The state snapshot and stream are enough to render the next rounds.
  }
}

let weightDirty = false;
const trainStatus = byId('train-status');
const btnRun = byId('btn-run');
const btnReset = byId('btn-reset');
const btnApply = byId('btn-apply');
function setRunButton(running) {
  if (!btnRun) return;
  btnRun.textContent = running ? 'Pause' : 'Start';
  btnRun.setAttribute('aria-pressed', running ? 'true' : 'false');
  btnRun.classList.toggle('primary', running);
}
function showOpt(id, text) {
  const out = byId(id);
  if (out) out.value = text;
}
for (const { key, input, value } of weights) {
  input.addEventListener('input', () => {
    weightDirty = true;
    value.textContent = Number(input.value).toFixed(2);
  });
  input.addEventListener('change', () => {
    weightDirty = true;
    void request('/api/lab/opts', {
      weights: Object.fromEntries(weights.map((w) => [w.key, Number(w.input.value)])),
    }).catch(() => {});
  });
}
btnReset?.addEventListener('click', async () => {
  btnReset.disabled = true;
  trainStatus.textContent = 'Resetting…';
  try {
    await request('/api/lab/reset', {});
    weightDirty = false;
    const state = await request('/api/lab/state');
    const history = await request('/api/lab/history?limit=' + roundLimit).catch(() => ({ rounds: state.last ? [state.last] : [] }));
    replaceRounds(history.rounds?.length ? history.rounds : (state.last ? [state.last] : []));
    setRunButton(state.running);
    trainStatus.textContent = 'Training reset.';
  } catch {
    trainStatus.textContent = 'Could not reset.';
  } finally {
    btnReset.disabled = false;
  }
});
btnRun?.addEventListener('click', async () => {
  const running = btnRun.getAttribute('aria-pressed') !== 'true';
  btnRun.disabled = true;
  try {
    const state = await request('/api/lab/run', { running });
    setRunButton(!!state.running);
    dataStatus.textContent = state.running ? 'Live data' : 'Lab paused';
    trainStatus.textContent = state.running ? 'Training running.' : 'Training paused.';
  } catch {
    trainStatus.textContent = 'Could not start or pause.';
  } finally {
    btnRun.disabled = false;
  }
});
btnApply?.addEventListener('click', async () => {
  btnApply.disabled = true;
  trainStatus.textContent = 'Applying to the live detector…';
  try {
    let applied;
    try {
      applied = await request('/api/lab/apply', {});
    } catch {
      applied = await request('/api/detector/config', {
        weights: Object.fromEntries(weights.map((w) => [w.key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()), Number(w.input.value)])),
        sensitivity: Number(sensitivity.value),
      });
    }
    trainStatus.textContent = 'Applied to the live detector.';
    if (applied?.config?.sensitivity != null) showSensitivity(applied.config.sensitivity);
  } catch {
    trainStatus.textContent = 'Could not apply to the live detector.';
  } finally {
    btnApply.disabled = false;
  }
});
const optMap = [
  { id: 'speed', field: 'roundsPerSec', out: (v) => `${Number(v).toFixed(2)} r/s` },
  { id: 'aggressiveness', field: 'aggressiveness', out: (v) => Number(v).toFixed(2) },
  { id: 'bots', field: 'bots', out: (v) => String(Math.round(v)) },
  { id: 'false-target', field: 'falseAlarmTarget', out: (v) => `${Number(v).toFixed(1)}%` },
];
function bindOpt({ id, field, out }) {
  const el = byId(id); if (!el) return;
  el.addEventListener('input', () => showOpt(id + '-value', out(el.value)));
  el.addEventListener('change', async () => {
    showOpt(id + '-value', out(el.value));
    try {
      await request('/api/lab/opts', { [field]: Number(el.value) });
    } catch {
      trainStatus.textContent = 'Could not save training options.';
    }
  });
}
optMap.forEach(bindOpt);
function applyOpts(opts) {
  if (!opts) return;
  if (Number.isFinite(opts.roundsPerSec)) {
    byId('speed').value = opts.roundsPerSec;
    showOpt('speed-value', `${Number(opts.roundsPerSec).toFixed(2)} r/s`);
  }
  if (Number.isFinite(opts.aggressiveness)) {
    byId('aggressiveness').value = opts.aggressiveness;
    showOpt('aggressiveness-value', Number(opts.aggressiveness).toFixed(2));
  }
  if (Number.isFinite(opts.bots)) {
    byId('bots').value = opts.bots;
    showOpt('bots-value', String(opts.bots));
  }
  if (Number.isFinite(opts.falseAlarmTarget) && opts.falseAlarmTarget <= 10) {
    byId('false-target').value = opts.falseAlarmTarget;
    showOpt('false-target-value', `${Number(opts.falseAlarmTarget).toFixed(1)}%`);
  }
}

const _discoverLab = discoverLab;
discoverLab = async function () {
  await _discoverLab();
  if (mode !== 'live') return;
  try {
    const state = await request('/api/lab/state');
    setRunButton(!!state.running);
    applyOpts(state.opts);
  } catch {}
};

void readConfig();
void discoverLab();
setInterval(() => {
  if (!savingSensitivity) void readConfig();
}, 5000);
