# Signal Scope Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in browser-based "living signal monitor" (`--scope`) that turns every numeric field of incoming sensor JSON into a real-time wave, so the developer can see at a glance that signals are arriving and that all of them come through.

**Architecture:** Three new modules under `src/scope/` — `SignalBuffer` (pure in-memory ring buffer that auto-detects channels from numeric keys), `ScopeServer` (registers `GET /` + SSE `GET /stream` on the *existing* express app), and `public/scope.html` (vanilla-canvas waves + raw-JSON panel + liveness bar). A tiny `scopeServer.record()` call is added at the end of the existing `/report` handler, gated by the `--scope` flag. The legacy single-value `semanticValue` path is preserved; a new optional `readings: {}` bundle carries multi-value sensors (BME280/688).

**Tech Stack:** Node.js (ESM), express (already a dependency), Server-Sent Events (native, no library), vanilla `<canvas>` + `EventSource` (no build step), `node:test`-style assertions matching the existing hand-rolled runner in `test/dreamlink.test.mjs`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/scope/SignalBuffer.js` (create) | Pure data structure: per-channel ring buffer; auto-create channel per numeric key; `record`, `getChannels`, `getBacklog`. No I/O, no timers. |
| `src/scope/ScopeServer.js` (create) | Transport/wiring: register `GET /` and `GET /stream` (SSE) on an existing express app; hold SSE client set; `record(sample)` → buffer + broadcast; clean up on disconnect. |
| `src/scope/public/scope.html` (create) | Single-file UI: `EventSource('/stream')`, per-channel canvas lanes on a shared time axis, raw-JSON panel, liveness bar. |
| `src/index.js` (modify) | Parse `--scope` flag; build `SignalBuffer` + `ScopeServer` when enabled; extract a `sample` and call `scopeServer.record()` at end of `/report`; accept optional `readings`. |
| `tools/feed.mjs` (create) | Dev simulator: POST random-walk multi-value packets (water-level / BME-style) to exercise the scope with no hardware. |
| `test/scope.test.mjs` (create) | Unit tests for `SignalBuffer` + integration test for `ScopeServer` SSE. |

**Decision — channel id format:** a channel is `"{probeId}.{key}"`, e.g. `creek_north.level` or `bme688_kitchen.temp`. Legacy packets (no `readings`) map to keys `val` and `drift`, giving channels `{probeId}.val` and `{probeId}.drift`.

**Decision — sample shape** (the single object passed across all modules):
```js
{ probeId: string, t: number, readings: { [key: string]: number }, anomaly: boolean }
```

---

## Task 1: SignalBuffer — record a sample and read it back

**Files:**
- Create: `src/scope/SignalBuffer.js`
- Test: `test/scope.test.mjs`

- [ ] **Step 1: Write the failing test**

Create `test/scope.test.mjs`:

```js
import assert from 'assert';
import { SignalBuffer } from '../src/scope/SignalBuffer.js';

let passed = 0, failed = 0;
const test = (name, fn) => {
    try { fn(); console.log(`  ✓ ${name}`); passed++; }
    catch (e) { console.log(`  ✗ ${name}\n    → ${e.message}`); failed++; }
};

console.log('\n=== SignalBuffer ===');

test('record() stores one sample under {probeId}.{key} channels', () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'creek_north', t: 1000, readings: { level: 42 }, anomaly: false });
    const backlog = buf.getBacklog();
    assert.deepStrictEqual(buf.getChannels(), ['creek_north.level']);
    assert.deepStrictEqual(backlog['creek_north.level'], [{ t: 1000, value: 42, anomaly: false }]);
});

// runner footer (kept at bottom of file; later tasks add tests above this line)
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test/scope.test.mjs`
Expected: FAIL — `Cannot find package` / `SignalBuffer is not a constructor` (module not created yet).

- [ ] **Step 3: Write minimal implementation**

Create `src/scope/SignalBuffer.js`:

```js
// In-memory ring buffer for live signal channels.
// A "channel" is "{probeId}.{key}" for each numeric key in a sample's readings.
export class SignalBuffer {
    constructor({ capacity = 600 } = {}) {
        this.capacity = capacity;
        this.channels = new Map(); // channelId -> array of { t, value, anomaly }
    }

    record(sample) {
        const { probeId, t, readings, anomaly = false } = sample;
        if (!probeId || !readings) return;
        for (const [key, value] of Object.entries(readings)) {
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            const id = `${probeId}.${key}`;
            let ring = this.channels.get(id);
            if (!ring) { ring = []; this.channels.set(id, ring); }
            ring.push({ t, value, anomaly });
            if (ring.length > this.capacity) ring.shift();
        }
    }

    getChannels() {
        return [...this.channels.keys()];
    }

    getBacklog() {
        const out = {};
        for (const [id, ring] of this.channels) out[id] = [...ring];
        return out;
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node test/scope.test.mjs`
Expected: PASS — `1 passed, 0 failed`.

- [ ] **Step 5: Commit**

```bash
git add src/scope/SignalBuffer.js test/scope.test.mjs
git commit -m "feat(scope): SignalBuffer records samples into per-channel rings"
```

---

## Task 2: SignalBuffer — multi-value bundle, auto-channel, ring eviction, isolation

**Files:**
- Modify: `test/scope.test.mjs` (add tests above the runner footer)

- [ ] **Step 1: Write the failing tests**

Insert these tests above the `// runner footer` line in `test/scope.test.mjs`:

```js
test('one packet with multiple readings creates one channel per numeric key', () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'bme688', t: 1, readings: { temp: 28, humidity: 65, pressure: 1013 }, anomaly: false });
    assert.deepStrictEqual(buf.getChannels().sort(), ['bme688.humidity', 'bme688.pressure', 'bme688.temp']);
});

test('non-numeric readings are ignored for waves', () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'p', t: 1, readings: { level: 5, label: 'high', bad: NaN }, anomaly: false });
    assert.deepStrictEqual(buf.getChannels(), ['p.level']);
});

test('a new key appearing later auto-creates a new channel', () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'p', t: 1, readings: { a: 1 }, anomaly: false });
    buf.record({ probeId: 'p', t: 2, readings: { a: 2, b: 9 }, anomaly: false });
    assert.deepStrictEqual(buf.getChannels().sort(), ['p.a', 'p.b']);
    assert.strictEqual(buf.getBacklog()['p.b'].length, 1);
});

test('ring evicts oldest when capacity exceeded', () => {
    const buf = new SignalBuffer({ capacity: 3 });
    for (let i = 0; i < 5; i++) buf.record({ probeId: 'p', t: i, readings: { v: i }, anomaly: false });
    const ring = buf.getBacklog()['p.v'];
    assert.strictEqual(ring.length, 3);
    assert.deepStrictEqual(ring.map(s => s.value), [2, 3, 4]);
});

test('channels are isolated per probe', () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'creek_north', t: 1, readings: { level: 10 }, anomaly: false });
    buf.record({ probeId: 'creek_south', t: 1, readings: { level: 99 }, anomaly: false });
    assert.strictEqual(buf.getBacklog()['creek_north.level'][0].value, 10);
    assert.strictEqual(buf.getBacklog()['creek_south.level'][0].value, 99);
});
```

- [ ] **Step 2: Run test to verify behavior**

Run: `node test/scope.test.mjs`
Expected: All 6 tests PASS (the Task 1 implementation already satisfies them — these lock the contract). If any fail, fix `SignalBuffer.js` minimally.

- [ ] **Step 3: Commit**

```bash
git add test/scope.test.mjs
git commit -m "test(scope): lock SignalBuffer multi-value, auto-channel, eviction, isolation"
```

---

## Task 3: ScopeServer — serve the page and stream SSE with backlog-first

**Files:**
- Create: `src/scope/ScopeServer.js`
- Modify: `test/scope.test.mjs`

- [ ] **Step 1: Write the failing integration test**

Add these imports to the TOP of `test/scope.test.mjs` (after the existing imports):

```js
import express from 'express';
import { ScopeServer } from '../src/scope/ScopeServer.js';

// async integration tests run after the sync ones; collected and awaited at the footer
const asyncTests = [];
const atest = (name, fn) => asyncTests.push([name, fn]);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
```

Add these async tests above the `// runner footer` line:

```js
atest('GET /stream sends backlog first, then live samples', async () => {
    const buf = new SignalBuffer({ capacity: 10 });
    buf.record({ probeId: 'creek_north', t: 1, readings: { level: 20 }, anomaly: false });

    const app = express();
    app.use(express.json());
    const scope = new ScopeServer(app, buf);
    const server = await new Promise(res => { const s = app.listen(0, () => res(s)); });
    const port = server.address().port;

    const events = [];
    const res = await fetch(`http://localhost:${port}/stream`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    // read first chunk = backlog event
    const read1 = await reader.read();
    events.push(decoder.decode(read1.value));

    // now push a live sample
    scope.record({ probeId: 'creek_north', t: 2, readings: { level: 25 }, anomaly: true });
    const read2 = await reader.read();
    events.push(decoder.decode(read2.value));

    await reader.cancel();
    await new Promise(r => server.close(r));

    const backlogMsg = events.find(e => e.includes('"type":"backlog"'));
    const sampleMsg = events.find(e => e.includes('"type":"sample"'));
    assert(backlogMsg, 'should receive a backlog event first');
    assert(backlogMsg.includes('creek_north.level'), 'backlog carries existing channel');
    assert(sampleMsg, 'should receive a live sample event');
    assert(sampleMsg.includes('"level":25'), 'live sample carries new value');
});

atest('record() also stores into the buffer', async () => {
    const buf = new SignalBuffer({ capacity: 10 });
    const app = express();
    const scope = new ScopeServer(app, buf);
    scope.record({ probeId: 'p', t: 1, readings: { v: 7 }, anomaly: false });
    assert.strictEqual(buf.getBacklog()['p.v'][0].value, 7);
});
```

Replace the `// runner footer` block at the bottom with:

```js
// runner footer
(async () => {
    console.log('\n=== ScopeServer (async) ===');
    for (const [name, fn] of asyncTests) {
        try { await fn(); console.log(`  ✓ ${name}`); passed++; }
        catch (e) { console.log(`  ✗ ${name}\n    → ${e.message}`); failed++; }
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed > 0 ? 1 : 0);
})();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test/scope.test.mjs`
Expected: FAIL — `ScopeServer is not a constructor` (module not created).

- [ ] **Step 3: Write minimal implementation**

Create `src/scope/ScopeServer.js`:

```js
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Registers the scope UI routes on an existing express app and fans samples
// out to connected browsers over Server-Sent Events.
export class ScopeServer {
    constructor(app, buffer) {
        this.buffer = buffer;
        this.clients = new Set(); // express response objects

        app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'scope.html'));
        });

        app.get('/stream', (req, res) => {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive'
            });
            // backlog first so the screen is never empty on connect
            this._send(res, { type: 'backlog', channels: this.buffer.getBacklog() });
            this.clients.add(res);
            req.on('close', () => this.clients.delete(res));
        });
    }

    _send(res, payload) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }

    record(sample) {
        this.buffer.record(sample);
        for (const res of this.clients) {
            this._send(res, { type: 'sample', sample });
        }
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node test/scope.test.mjs`
Expected: PASS — all sync + async tests green.

- [ ] **Step 5: Commit**

```bash
git add src/scope/ScopeServer.js test/scope.test.mjs
git commit -m "feat(scope): ScopeServer serves page + SSE stream with backlog-first"
```

---

## Task 4: scope.html — vanilla canvas waves, lanes on a shared time axis

**Files:**
- Create: `src/scope/public/scope.html`

This is a UI file with no unit test (it runs in the browser). It is verified manually in Task 6.

- [ ] **Step 1: Create the page**

Create `src/scope/public/scope.html`:

```html
<!DOCTYPE html>
<html lang="th" class="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DreamLink Signal Scope</title>
<script src="https://cdn.tailwindcss.com"></script>
<style>
  /* only what Tailwind utilities can't express: the live-pulse glow */
  #pulse.live { background: #46ff7a; box-shadow: 0 0 12px #46ff7a; }
</style>
</head>
<body class="m-0 font-mono bg-[#0a0e0a] text-[#b8ffc8]">
<header class="flex items-center gap-3 px-4 py-2.5 border-b border-[#1d3a24]">
  <div id="pulse" class="w-2.5 h-2.5 rounded-full bg-[#2f6b3d] transition-all duration-150"></div>
  <div id="status" class="text-[13px] text-[#7fd99a]">ยังไม่มีสัญญาณ... กำลังฟังอยู่</div>
</header>
<main class="flex h-[calc(100vh-43px)]">
  <canvas id="scope" class="flex-1 block bg-[#060906]"></canvas>
  <aside class="w-80 border-l border-[#1d3a24] p-2.5 overflow-auto text-xs">
    <h2 class="text-xs text-[#7fd99a] mt-1 mb-2 font-semibold">JSON ดิบล่าสุด</h2>
    <pre id="raw" class="whitespace-pre-wrap break-words bg-[#0c140d] border border-[#1d3a24] p-2 rounded-md text-[#cfeede]">—</pre>
  </aside>
</main>
<div id="empty" class="absolute inset-x-0 top-[43px] text-center mt-[40vh] text-[#4f7a5c] mr-80">ยังไม่มีสัญญาณ</div>

<script>
const WINDOW_MS = 30000;      // show last 30s on screen
const CAP = 600;              // max points kept per channel in-page
const COLORS = ['#46ff7a','#5cc8ff','#ffd24a','#ff7ad9','#b98cff','#ff9a5c','#7affd0','#ff6b6b'];

const channels = new Map();   // id -> { points: [{t,value,anomaly}], color }
let lastPacketAt = 0;
let colorIdx = 0;

const canvas = document.getElementById('scope');
const ctx = canvas.getContext('2d');
const pulse = document.getElementById('pulse');
const statusEl = document.getElementById('status');
const rawEl = document.getElementById('raw');
const emptyEl = document.getElementById('empty');

function resize() {
  canvas.width = canvas.clientWidth * devicePixelRatio;
  canvas.height = canvas.clientHeight * devicePixelRatio;
}
window.addEventListener('resize', resize);
resize();

function ensureChannel(id) {
  if (!channels.has(id)) {
    channels.set(id, { points: [], color: COLORS[colorIdx++ % COLORS.length] });
  }
  return channels.get(id);
}

function pushPoint(id, point) {
  const ch = ensureChannel(id);
  ch.points.push(point);
  if (ch.points.length > CAP) ch.points.shift();
}

const es = new EventSource('/stream');
es.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === 'backlog') {
    for (const [id, ring] of Object.entries(msg.channels)) {
      for (const p of ring) pushPoint(id, p);
    }
  } else if (msg.type === 'sample') {
    const { probeId, t, readings, anomaly } = msg.sample;
    for (const [key, value] of Object.entries(readings)) {
      if (typeof value !== 'number' || !isFinite(value)) continue;
      pushPoint(`${probeId}.${key}`, { t, value, anomaly });
    }
    lastPacketAt = performance.now();
    rawEl.textContent = JSON.stringify(msg.sample, null, 2);
    pulse.classList.add('live');
    setTimeout(() => pulse.classList.remove('live'), 150);
  }
};

function draw() {
  const now = Date.now();
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const ids = [...channels.keys()];
  emptyEl.style.display = ids.length ? 'none' : 'block';

  // liveness text
  if (lastPacketAt) {
    const ago = ((performance.now() - lastPacketAt) / 1000).toFixed(1);
    statusEl.textContent = `● กำลังฟัง · สัญญาณล่าสุด ${ago} วินาทีที่แล้ว`;
  }

  // grid
  ctx.strokeStyle = '#11201400'; // faint
  ctx.strokeStyle = 'rgba(70,255,122,0.06)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= 6; gx++) {
    const x = (gx / 6) * W;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }

  const laneH = H / Math.max(ids.length, 1);
  ids.forEach((id, li) => {
    const ch = channels.get(id);
    const pts = ch.points.filter(p => p.t >= now - WINDOW_MS);
    const top = li * laneH;
    // lane label
    ctx.fillStyle = ch.color;
    ctx.font = `${12 * devicePixelRatio}px ui-monospace, monospace`;
    ctx.fillText(id, 8 * devicePixelRatio, top + 16 * devicePixelRatio);

    if (pts.length < 2) return;
    let min = Infinity, max = -Infinity;
    for (const p of pts) { if (p.value < min) min = p.value; if (p.value > max) max = p.value; }
    if (min === max) { min -= 1; max += 1; }
    const pad = laneH * 0.22;
    const y = v => top + laneH - pad - ((v - min) / (max - min)) * (laneH - 2 * pad);
    const x = t => ((t - (now - WINDOW_MS)) / WINDOW_MS) * W;

    // wave
    ctx.beginPath();
    pts.forEach((p, i) => { const px = x(p.t), py = y(p.value); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.strokeStyle = ch.color; ctx.lineWidth = 1.5 * devicePixelRatio;
    ctx.shadowColor = ch.color; ctx.shadowBlur = 6;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // anomaly markers (glow red)
    ctx.fillStyle = '#ff5252';
    for (const p of pts) {
      if (!p.anomaly) continue;
      ctx.beginPath(); ctx.arc(x(p.t), y(p.value), 3 * devicePixelRatio, 0, Math.PI * 2); ctx.fill();
    }

    // current value readout
    const latest = pts[pts.length - 1];
    ctx.fillStyle = ch.color;
    ctx.fillText(latest.value.toFixed(1), W - 60 * devicePixelRatio, top + 16 * devicePixelRatio);
  });

  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
</script>
</body>
</html>
```

- [ ] **Step 2: Sanity-check the file parses (no syntax crash on serve)**

Run: `node -e "import('fs').then(fs=>{const s=fs.readFileSync('src/scope/public/scope.html','utf8'); if(!s.includes('EventSource')) throw new Error('missing client'); console.log('scope.html OK', s.length, 'bytes');})"`
Expected: `scope.html OK <n> bytes`

- [ ] **Step 3: Commit**

```bash
git add src/scope/public/scope.html
git commit -m "feat(scope): vanilla-canvas scope UI with lanes, raw JSON, liveness"
```

---

## Task 5: Wire `--scope` into index.js (additive, production path untouched)

**Files:**
- Modify: `src/index.js`

- [ ] **Step 1: Add the flag and module imports**

In `src/index.js`, add after the existing util imports (currently lines 25-26):

```js
import { SignalBuffer } from './scope/SignalBuffer.js';
import { ScopeServer } from './scope/ScopeServer.js';
```

In the CLI ARGS block (after line 32 `const IS_HEADLESS = args.includes('--headless');`), add:

```js
const SCOPE_ENABLED = args.includes('--scope');
const SCOPE_CAP = parseInt(args.find(a => a.startsWith('--scope-buffer='))?.split('=')[1] || '600', 10);
```

- [ ] **Step 2: Construct ScopeServer when enabled**

In `src/index.js`, inside the `app.listen`/express setup region — immediately after `app.use(express.json());` (currently line 125) — add:

```js
let scopeServer = null;
if (SCOPE_ENABLED) {
    const signalBuffer = new SignalBuffer({ capacity: SCOPE_CAP });
    scopeServer = new ScopeServer(app, signalBuffer);
    dashboard.log(`[Scope] Signal Scope enabled (buffer=${SCOPE_CAP}). Open http://localhost:${PORT}/`);
}
```

- [ ] **Step 3: Accept optional `readings` and feed the scope from `/report`**

In the `/report` handler, change the destructuring line (currently line 128) from:

```js
const { probeId, timestamp, semanticValue, localBaseline, drift } = req.body;
```
to:
```js
const { probeId, timestamp, semanticValue, localBaseline, drift, readings } = req.body;
```

Then at the END of the handler, immediately before `res.send({ status: "acknowledged", globalBaseline });` (currently line 155), add:

```js
// Scope feed (debug instrument; never affects interpretation)
if (scopeServer) {
    try {
        const safe = probeId.replace(/-/g, '_');
        const waveReadings = readings && typeof readings === 'object'
            ? readings
            : { val: semanticValue, drift };
        scopeServer.record({
            probeId: safe,
            t: timestamp || Date.now(),
            readings: waveReadings,
            anomaly: Math.abs(drift) > 5.0
        });
    } catch (e) {
        dashboard.log(`[Scope] record skipped: ${e.message}`);
    }
}
```

- [ ] **Step 4: Verify existing tests still pass (regression)**

Run: `npm test`
Expected: `All 10 tests passed!` (legacy path unchanged — `/report` behavior is identical when `--scope` is off and when `readings` is absent).

- [ ] **Step 5: Verify scope tests still pass**

Run: `node test/scope.test.mjs`
Expected: all scope tests green.

- [ ] **Step 6: Smoke-test the wired server (headless + curl + readings bundle)**

Run:
```bash
node src/index.js --headless --scope > /tmp/scope.log 2>&1 &
SVR=$!; sleep 2
curl -s -X POST localhost:3000/report -H 'Content-Type: application/json' \
  -d '{"probeId":"creek_north","readings":{"level":42.5,"temp":24.1},"drift":0}'
curl -s -X POST localhost:3000/report -H 'Content-Type: application/json' \
  -d '{"probeId":"creek_north","readings":{"level":58.0,"temp":24.0},"drift":12}'
sleep 0.5; kill $SVR
grep -q "Scope" /tmp/scope.log && echo "SCOPE WIRED OK"
```
Expected: two `{"status":"acknowledged",...}` responses and `SCOPE WIRED OK`.

- [ ] **Step 7: Commit**

```bash
git add src/index.js
git commit -m "feat(scope): wire --scope flag and readings bundle into /report"
```

---

## Task 6: Feeder simulator + manual visual verification

**Files:**
- Create: `tools/feed.mjs`

- [ ] **Step 1: Write the simulator**

Create `tools/feed.mjs`:

```js
// Dev simulator — stands in for an ESP32/M5Stack creek-level sensor.
// Usage: node tools/feed.mjs   (POSTs a multi-value packet every 500ms)
const URL = process.env.SCOPE_URL || 'http://localhost:3000/report';
const PROBE = process.env.PROBE || 'creek_north';

let level = 40;     // water level (cm)
let temp = 24;      // water temp (C)
let prevLevel = level;

setInterval(async () => {
    // random walk; occasional surge to exercise anomaly + visible rise/fall
    level += (Math.sin(Date.now() / 7000) * 1.5) + (Math.random() - 0.5) * 2;
    temp += (Math.random() - 0.5) * 0.2;
    const surge = Math.random() < 0.05 ? (Math.random() * 25) : 0;
    level += surge;
    const drift = level - prevLevel;
    prevLevel = level;

    const body = {
        probeId: PROBE,
        timestamp: Date.now(),
        readings: { level: +level.toFixed(2), temp: +temp.toFixed(2) },
        drift: +drift.toFixed(2)
    };
    try {
        await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        process.stdout.write(`\rlevel=${body.readings.level}  drift=${body.drift}     `);
    } catch (e) {
        console.error('\nfeed error:', e.message);
    }
}, 500);
```

- [ ] **Step 2: Run the full live loop and verify by eye**

Terminal A:
```bash
node src/index.js --headless --scope
```
Terminal B:
```bash
node tools/feed.mjs
```
Browser: open `http://localhost:3000/`

Expected (manual verification checklist):
- Two lanes appear automatically: `creek_north.level` and `creek_north.temp` (auto-discovery works — neither was hardcoded).
- Waves scroll right→left and move with the values.
- Liveness dot pulses green and "สัญญาณล่าสุด N วินาทีที่แล้ว" updates.
- Raw JSON panel shows the latest packet; its numbers match the wave heights.
- On a surge, a red anomaly dot appears on the `level` lane (drift > 5).
- Stop `feed.mjs` → liveness "ago" keeps climbing (you can see data stopped) but the page does not crash.

- [ ] **Step 3: Commit**

```bash
git add tools/feed.mjs
git commit -m "feat(scope): add creek-level feeder simulator for hardware-free testing"
```

---

## Task 7: Document the scope (README pointer)

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Add a short usage section**

Append to `README.md` a section:

```markdown
## Signal Scope (debug)

Watch incoming sensor signals as live waves in the browser — useful for
verifying a sensor (e.g. a creek water-level probe) is reporting all its
values before you trust the interpretation.

```bash
node src/index.js --headless --scope     # start Oracle with the scope
# open http://localhost:3000/
node tools/feed.mjs                       # optional: simulate a sensor (no hardware)
```

Any numeric field in the posted JSON (`readings: { level, temp, ... }`) becomes
its own wave automatically. Legacy `semanticValue` packets still work.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: document --scope signal monitor and feeder"
```

---

## Self-Review notes

- **Spec coverage:** auto-discover channels (Tasks 1-2, 4), raw JSON panel + liveness (Task 4), `readings` bundle + backward compat (Tasks 5), SSE backlog-first (Task 3), in-memory ring with eviction (Tasks 1-2), shared time axis for relationship-by-eye (Task 4 draw loop), opt-in `--scope` with zero overhead when off (Task 5), feeder stand-in (Task 6), regression of 10 existing tests (Task 5 Step 4), tests for buffer + SSE (Tasks 1-3). Water-level use case is the concrete subject of the feeder (Task 6) and README (Task 7).
- **Type consistency:** the `sample` shape `{ probeId, t, readings, anomaly }` is identical across `SignalBuffer.record`, `ScopeServer.record`, the `/report` feed, and the `scope.html` client. Channel id `"{probeId}.{key}"` is computed the same way in `SignalBuffer` and in `scope.html`.
- **No placeholders:** every code/step is concrete.
