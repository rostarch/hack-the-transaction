import './env.js';
import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as payments from './payments/index.js';
import { Casino } from './casino/index.js';
import { CasinoError } from './casino/money.js';
import { createDetector, DetectorConfigError } from './detector/index.js';
import { createLab, toDetectorConfig } from './lab/index.js';
import { createJourney } from './journey/index.js';
import { createPresenter } from './presenter/index.js';
import { createScale } from './scale/index.js';
import { renderReport } from './scale/report.js';
import { stripeMode, runPaymentSample } from './payments/stripe.js';
import * as obp from './payments/obp.js';
import { adapt, buildPaymentSample, DEFAULT_RULES, initialAttackerParams, runRound } from './engine/index.js';

const publicRoot = fileURLToPath(new URL('../public', import.meta.url));
const contentTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

class BadRequest extends Error {}

function json(response, value, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function body(request) {
  let raw = '';
  request.setEncoding('utf8');
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 16384) {
      request.resume();
      throw new BadRequest('Request body is too large');
    }
  }
  try {
    const value = raw ? JSON.parse(raw) : {};
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // All invalid JSON bodies use the same response.
  }
  throw new BadRequest('Expected a JSON object');
}

function validatePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new BadRequest('Expected a rules patch');
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(DEFAULT_RULES, key)) throw new BadRequest('Unknown rule');
    if (key === 'graphCheck' && typeof value === 'boolean') continue;
    if (key !== 'graphCheck' && Number.isFinite(value) && value >= 0
      && value <= Number.MAX_SAFE_INTEGER / 100 && (key !== 'anomalyThreshold' || value <= 1)) continue;
    throw new BadRequest('Invalid rule value');
  }
  return patch;
}

async function staticFile(path, response) {
  const file = resolve(publicRoot, '.' + (path === '/' ? '/story/index.html' : path === '/floor' ? '/index.html' : path === '/table' ? '/table.html' : path === '/lab' ? '/lab/index.html' : path));
  if (file.startsWith(publicRoot + sep)) {
    try {
      const contents = await readFile(file);
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      return response.end(contents);
    } catch (error) {
      if (!['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('Not found');
}

function initialState() {
  return { rules: { ...DEFAULT_RULES }, round: 0, generation: 0,
    attackerParams: initialAttackerParams(), last: null, rulesChangedSinceLastRound: false };
}

function arenaRoutes({ bank = obp, payments = runPaymentSample, mode = stripeMode } = {}) {
  let state = initialState();
  let banks = [];
  let banksRequest;
  let queue = Promise.resolve();
  function serialize(operation) {
    const pending = queue.then(operation);
    queue = pending.catch(() => {});
    return pending;
  }
  function stateSnapshot() {
    const { backend, label } = bank.obpStatus();
    const { round, generation, rules, last } = state;
    banksRequest ??= Promise.resolve().then(() => bank.publicBanks())
      .then((list) => { banks = list; }).catch(() => {});
    return { round, generation, rules, defaultRules: DEFAULT_RULES,
      obp: { backend, label, publicBanks: banks }, stripe: { mode: mode() }, last };
  }

  return async (request, response, route) => {
    try {
      switch (route) {
        case 'GET /api/arena/state':
          return json(response, stateSnapshot());
        case 'GET /api/arena/admin/obp': {
          const { backend, label, entitlements } = await serialize(() => bank.initObp());
          return json(response, { backend, label, entitlements });
        }
        case 'POST /api/arena/reset':
          return await serialize(() => {
            state = initialState();
            json(response, stateSnapshot());
          });
        case 'POST /api/arena/rules': {
          const input = await body(request);
          return await serialize(() => {
            let patch;
            if (Object.hasOwn(input, 'suggestionId')) {
              const suggestion = state.last?.suggestions.find((entry) => entry.id === input.suggestionId);
              if (!suggestion) throw new BadRequest('Unknown suggestion id');
              patch = { [suggestion.ruleKey]: suggestion.to };
            } else {
              patch = validatePatch(input.patch);
            }
            if (Object.keys(patch).some((key) => patch[key] !== state.rules[key])) {
              state.rules = { ...state.rules, ...patch };
              state.rulesChangedSinceLastRound = true;
            }
            json(response, { rules: state.rules });
          });
        }
        case 'POST /api/arena/round': {
          const input = await body(request);
          if (Object.hasOwn(input, 'stripe') && typeof input.stripe !== 'boolean') {
            throw new BadRequest('Expected stripe to be a boolean');
          }
          return await serialize(async () => {
            // Demo story: the round right after a rules change replays the SAME attackers against the new rules;
            // the round after that, attackers adapt (parameter search against what blocked them).
            const { last, rules, rulesChangedSinceLastRound, adaptNext } = state;
            const round = state.round + 1;
            const generation = state.generation + Number(Boolean(adaptNext));
            const { attackerParams, adaptations } = adaptNext
              ? adapt(state.attackerParams, last, rules)
              : { attackerParams: state.attackerParams, adaptations: [] };
            // population is seeded by generation only, so unchanged attackers replay identically
            const { result } = await runRound({ round: 1, generation, rules, attackerParams, obp: bank });
            result.round = round;
            result.adaptations = adaptations;
            result.payments = input.stripe === false ? [] : await payments(buildPaymentSample(result));
            state = { rules, round, generation, attackerParams, last: result, rulesChangedSinceLastRound: false,
              adaptNext: Boolean(rulesChangedSinceLastRound) };
            json(response, result);
          });
        }
        default:
          return json(response, { error: 'Unknown route' }, 400);
      }
    } catch (error) {
      if (error instanceof BadRequest || error instanceof URIError) {
        return json(response, { error: error instanceof BadRequest ? error.message : 'Invalid path' }, 400);
      }
      return json(response, { error: 'Internal server error' }, 500);
    }
  };
}

function bearer(request) {
  return /^Bearer ([^\s]+)$/i.exec(request.headers?.authorization ?? '')?.[1];
}

function detectorSweep(casino, detector) {
  const { players } = casino.truth();
  const humans = players.filter(({ kind }) => kind === 'sim').length;
  function point(sensitivity) {
    let botsCaught = 0;
    let humansFlagged = 0;
    let exposureCents = 0;
    for (const { playerId, kind } of players) {
      const level = detector.levelAt(playerId, sensitivity);
      if (kind === 'api') {
        if (level === 'hold') botsCaught++;
        else exposureCents += casino.players.get(playerId).balance;
      } else if (kind === 'sim' && (level === 'review' || level === 'hold')) {
        humansFlagged++;
      }
    }
    return { sensitivity, botsCaught, humansFlagged,
      falsePositivePct: humans ? 100 * humansFlagged / humans : 0, exposureEur: exposureCents / 100 };
  }
  return {
    points: Array.from({ length: 10 }, (_, index) => point((index + 1) / 10)),
    current: point(detector.getConfig().sensitivity),
  };
}

export function createServer(options = {}) {
  const {
    seed = Number(process.env.SEED ?? 7), speed = Number(process.env.SPEED ?? 10), adapter = payments,
  } = options;
  const casino = new Casino({ seed, speed, adapter });
  const arena = arenaRoutes(options);
  const clients = new Set();

  function write(client, chunk) {
    if (client.destroyed || client.writableLength > 256 * 1024) client.destroy();
    else client.write(chunk);
  }
  function frame(event) { return 'data: ' + JSON.stringify(event) + '\n\n'; }
  casino.on('event', (event) => {
    if (!clients.size) return;
    const message = frame(event);
    for (const client of clients) write(client, message);
  });
  const detector = createDetector(casino);
  const lab = createLab({ seed, publish: casino.publish.bind(casino) });
  if (process.env.LAB !== 'off' && (options.startLab ?? !process.env.NODE_TEST_CONTEXT)) lab.start();
  function applyLabConfig(config) {
    const cfg = toDetectorConfig(config);
    if (detector.updateConfig) return detector.updateConfig(cfg);
    // TODO(C13): Use the live detector setter once its configuration API lands.
    return detector.setConfig?.(cfg);
  }
  const journey = createJourney(casino, detector);
  const scale = createScale();
  const presenter = createPresenter(casino, journey);
  casino.holdPolicy = detector.holdPolicy;
  casino.suspicion = () => detector.snapshot().players;
  // The casino announces its initial roster during construction.
  casino.publish('snapshot', null, casino.snapshot());
  const heartbeat = setInterval(() => {
    for (const client of clients) write(client, ': ping\n\n');
  }, 15000);
  heartbeat.unref();

  const server = createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const path = decodeURIComponent(url.pathname);
      const route = request.method + ' ' + path;
      if (path.startsWith('/api/arena/')) return await arena(request, response, route);
      switch (route) {
        case 'GET /api/lab/state':
          return json(response, lab.state());
        case 'GET /api/lab/history': {
          const limit = Number(url.searchParams.get('limit') ?? 200);
          if (!Number.isSafeInteger(limit) || limit < 0) throw new BadRequest('Limit must be a non-negative integer');
          return json(response, { rounds: lab.history(limit) });
        }
        case 'POST /api/lab/reset': {
          const { seed } = await body(request);
          if (seed !== undefined && !Number.isSafeInteger(seed)) throw new BadRequest('Seed must be an integer');
          return json(response, lab.reset(seed));
        }
        case 'POST /api/lab/autotune': {
          const { on } = await body(request);
          if (typeof on !== 'boolean') throw new BadRequest('Expected on to be a boolean');
          return json(response, lab.setAutoTune(on, applyLabConfig));
        }
        case 'POST /api/lab/run': {
          const { running } = await body(request);
          if (typeof running !== 'boolean') throw new BadRequest('Expected running to be a boolean');
          if (running) lab.start(); else lab.stop();
          return json(response, lab.state());
        }
        case 'POST /api/lab/opts': {
          const patch = await body(request);
          return json(response, lab.setOpts(patch));
        }
        case 'POST /api/lab/apply': {
          const cfg = toDetectorConfig(lab.state().best || lab.state().last || {});
          const applied = applyLabConfig({ ...lab.state().best, weights: lab.state().best?.weights, sensitivity: lab.state().best?.sensitivity });
          return json(response, { ok: true, config: applied || cfg });
        }
        case 'GET /api/state':
          return json(response, casino.snapshot());
        case 'GET /api/suspicion':
          return json(response, detector.snapshot());
        case 'GET /api/detector/config':
          return json(response, detector.getConfig());
        case 'POST /api/detector/config':
          return json(response, detector.updateConfig(await body(request)));
        case 'GET /api/detector/sweep':
          return json(response, detectorSweep(casino, detector));
        case 'GET /api/journey':
          return json(response, journey.get());
        case 'POST /api/scale/run': {
          const { hands = 300, seed = 7, rules = {} } = await body(request);
          if (!Number.isInteger(hands) || hands < 1 || hands > 3000) throw new BadRequest('Hands must be an integer from 1 to 3000');
          if (!Number.isSafeInteger(seed)) throw new BadRequest('Seed must be an integer');
          return json(response, await scale.run({ hands, seed, rules: validatePatch(rules) }));
        }
        case 'POST /api/scale/apply': {
          const { suggestionId } = await body(request);
          if (typeof suggestionId !== 'string' || !suggestionId) throw new BadRequest('Expected a suggestion id or all');
          const result = await scale.apply(suggestionId);
          if (!result) throw new BadRequest('No scale run or unknown suggestion id');
          return json(response, result);
        }
        case 'GET /api/scale/report': {
          const report = renderReport(await scale.report(), adapter.status());
          response.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Disposition': 'inline',
          });
          return response.end(report);
        }
        case 'GET /api/presenter':
          return json(response, presenter.state());
        case 'POST /api/presenter': {
          const state = presenter.jump(await body(request));
          if (!state) throw new BadRequest('Invalid presenter index, step, act or player id');
          return json(response, state);
        }
        case 'POST /api/presenter/next':
          return json(response, presenter.next());
        case 'POST /api/presenter/prev':
          return json(response, presenter.prev());
        case 'GET /join':
          return await staticFile('/join.html', response);
        case 'GET /api/stream':
          response.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
          });
          clients.add(response);
          response.once('close', () => clients.delete(response));
          return write(response, frame(casino.hello()));
        case 'POST /api/session':
          return json(response, await casino.session(await body(request)));
        case 'POST /api/bet':
          return json(response, casino.bet(bearer(request), await body(request)));
        case 'POST /api/action':
          return json(response, casino.action(bearer(request), await body(request)));
        case 'POST /api/cashout':
          return json(response, await casino.cashout(bearer(request), await body(request)));
        case 'POST /api/reset': {
          const result = casino.reset(await body(request));
          presenter.reset();
          return json(response, result);
        }
        case 'POST /api/speed': {
          const { speed } = await body(request);
          return json(response, casino.setSpeed(speed));
        }
        case 'GET /admin/truth':
          return json(response, casino.truth());
        case 'GET /admin/obp':
          return json(response, adapter.status().obp);
        case 'GET /admin/obp/proof':
          return json(response, await adapter.obpProof?.() ?? { backend: 'n/a' });
        case 'GET /admin/payments':
          return json(response, adapter.status());
        default:
          if (request.method === 'GET' && /^\/api\/journey\/[^/]+$/.test(path)) {
            const result = journey.get(path.slice('/api/journey/'.length));
            if (!result.player) return json(response, { error: 'unknown_player', message: 'Unknown player' }, 404);
            return json(response, result);
          }
          if (request.method === 'GET' && !path.startsWith('/api/') && !path.startsWith('/admin/')) {
            return await staticFile(path, response);
          }
          return json(response, { error: 'unknown_route', message: 'Unknown route' }, 404);
      }
    } catch (error) {
      if (error instanceof CasinoError) return json(response, { error: error.code, message: error.message }, error.status);
      if (error instanceof BadRequest || error instanceof DetectorConfigError || error instanceof URIError) {
        return json(response, { error: 'bad_request', message: error instanceof URIError ? 'Invalid path' : error.message }, 400);
      }
      return json(response, { error: 'internal_error', message: 'Internal server error' }, 500);
    }
  });

  const close = server.close.bind(server);
  server.close = (callback) => {
    lab.stop();
    casino.close();
    clearInterval(heartbeat);
    for (const client of clients) client.end();
    clients.clear();
    return close(callback);
  };
  return server;
}

export async function start(port = Number(process.env.PORT || 3000)) {
  await payments.init();
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  console.log(`House Edge on http://localhost:${server.address().port}/table`);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start();
}
