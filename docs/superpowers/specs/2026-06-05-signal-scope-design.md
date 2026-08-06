# Signal Scope — Design Spec

**Date:** 2026-06-05
**Repo:** dreamlink (DreamLink Oracle)
**Status:** Approved for implementation

---

## 1. What this is

A **living signal monitor** — a debug instrument for the developer, not a product feature.

When sensors POST signals to the Oracle, this tool turns the incoming JSON into **waves you can watch in a browser**, so you can answer one question at a glance:

> "Are the signals arriving, and are they ALL coming through?"

It is *not* a scientific oscilloscope. No thresholds to read, no statistics to interpret. You watch it breathe.

**Production is untouched.** The Oracle keeps running `--headless` and just interprets signals as before. The scope is an **opt-in** debug layer (`--scope` flag) on the express server that already exists.

---

## 2. Guiding principles (UX lens)

- **Watch it breathe, don't read a meter.** Liveness first: you should see *that* data is flowing before you read *what* the values are.
- **See every signal, automatically.** Any numeric field in the incoming JSON becomes its own wave — no hardcoding. A new sensor field appears → a new lane appears on its own. This directly answers "did we get all of them?"
- **Trust through transparency.** Raw JSON shown next to the waves, so "the number and the wave match" is visible, not assumed.
- **Kind, not clever.** No math required to understand the screen. Anomaly = a wave simply glows red. Plain-language labels.
- **The human eye is the correlation engine.** All waves share one wall-clock time axis. You see "door opens → temp rises → gas drops" with your eyes — no correlation math in MVP.

### Explicitly out of scope (YAGNI)
- ❌ Threshold lines (±5.0), EMA baseline as a headline channel, phosphor/decay jargon
- ❌ Persistent storage / on-disk timeseries (in-memory only for now)
- ❌ Computed correlation coefficients
- ❌ Any change to how production interprets signals

---

## 3. Protocol extension (backward compatible)

Today a packet carries a single value:
```json
{ "probeId": "probe_1", "semanticValue": 210, "drift": 12 }
```

Multi-value sensors (BME280/BME688) send several readings from one chip at one instant. Extend the packet to carry a **bundle**:
```json
{
  "probeId": "bme688_kitchen",
  "readings": { "temp": 28.4, "humidity": 65, "pressure": 1013, "gas": 12000 }
}
```

Rules:
- **`readings` is optional.** If absent, the existing `semanticValue` / `drift` path works unchanged (backward compat — the 10 existing tests must stay green).
- Every key in `readings` is injected into the world as `ground.{probeId}.{key}` (extends the current `ground.{id}.val` pattern).
- All keys in one packet share **one timestamp** (they arrived together).
- Non-numeric values in `readings` are ignored for waveform purposes (still shown in raw JSON panel).

---

## 4. Architecture

Three modules with clear, single responsibilities. All new code lives under `src/scope/`.

```
src/scope/
  SignalBuffer.js    in-memory ring buffer; auto-detects channels from numeric keys
  ScopeServer.js     express routes: GET / (serve html), GET /stream (SSE)
  public/scope.html  canvas waves + raw-JSON panel + liveness bar (vanilla, single file)
```

### 4.1 SignalBuffer.js (pure data structure → unit-testable)
- Holds, per channel, a ring of the last **N** samples (default **N = 600**, ≈ 1 minute at 10 Hz; configurable).
- A **channel** is identified as `"{probeId}.{key}"` — e.g. `bme688_kitchen.temp`.
- `record(sample)` where `sample = { probeId, t, readings: {key: number}, anomaly: bool }`:
  - For each numeric key in `readings`, append `{ t, value }` to that channel's ring, evicting the oldest when full.
  - Auto-creates the channel on first sight of a key.
- `getChannels()` → list of known channel ids (so the UI can lay out lanes).
- `getBacklog()` → all channels' current contents (sent to a browser on connect so the screen isn't empty).
- No timers, no I/O. Pure in/out.

### 4.2 ScopeServer.js (wiring + transport)
- Constructed with `(expressApp, signalBuffer)`. Registers two routes on the **existing** app:
  - `GET /` → serves `public/scope.html`.
  - `GET /stream` → SSE. On connect: flush `getBacklog()` as an initial event, then add the client to a live set.
- `record(sample)` → forwards to `SignalBuffer.record()` **and** `broadcast(sample)` to all SSE clients.
- Maintains a `Set` of connected SSE responses. On client disconnect (`req.on('close')`), remove from the set (no memory leak).

### 4.3 public/scope.html (vanilla canvas, zero-dep)
- Single HTML file: `<canvas>` + a small raw-JSON panel + a liveness bar. No build step, no libraries.
- Opens `new EventSource('/stream')`.
- On the initial backlog event: pre-fill in-page per-channel arrays.
- On each live sample: append to the matching channel arrays; if a channel is new, create a lane automatically.
- `requestAnimationFrame` draw loop (~60 fps):
  - One **lane per channel**, stacked, each auto-scaled to its own min/max so different units (°C vs Pa) all read clearly.
  - **Shared horizontal time axis** across all lanes (this is what makes relationships visible).
  - Plain-language label per lane (the channel id).
  - Anomaly samples render the wave segment **red**; normal = the channel's color.
  - Liveness bar: shows "● กำลังฟัง · สัญญาณล่าสุด N วินาทีที่แล้ว"; when a packet lands the bar pulses. Empty state: "ยังไม่มีสัญญาณ... กำลังฟังอยู่".
  - Raw-JSON panel: shows the most recent packet(s) so numbers and waves can be cross-checked.

---

## 5. Data flow

```
POST /report   (all existing logic preserved, runs in every mode)
   └─ if --scope enabled:
        build sample { probeId, t, readings, anomaly }
          readings = packet.readings  (or { val: semanticValue, drift } for legacy packets)
          anomaly  = existing |drift| > 5.0 check
        → scopeServer.record(sample)
              → SignalBuffer.record(sample)     (store into rings, auto-create channels)
              → broadcast(sample)               (push to all SSE clients)

GET /        → scope.html
GET /stream  → SSE: send getBacklog() once, then stream live samples
```

Integration point in `src/index.js` is intentionally tiny: when `--scope` is set, construct `SignalBuffer` + `ScopeServer(app, buffer)` after the express app is created, and add a single `scopeServer.record(...)` call at the end of the existing `/report` handler. Nothing in the handler's current behavior changes.

---

## 6. Error handling

- SSE client disconnect → removed from the client set automatically (no leak).
- `--scope` off → no buffer, no routes, zero overhead.
- Ring buffer full → evict oldest (bounded memory, never grows unbounded).
- Non-numeric `readings` values → skipped for waves, still visible in raw JSON panel.
- A malformed packet must never crash `/report`; scope recording is wrapped so a scope error can't take down signal interpretation (production path stays safe).

---

## 7. Testing

- **SignalBuffer (unit):** ring eviction at capacity; per-channel isolation; auto-creation of a channel on first unseen key; backlog returns expected shape.
- **ScopeServer (integration, extends `test/` pattern):** connect to `/stream`, assert backlog arrives first, then a live `record()` is received by the client; disconnect removes the client.
- **Regression:** all 10 existing tests stay green (legacy single-value path unchanged).

---

## 8. CLI

- New flag: `--scope` (opt-in). Default off.
- Optional: `--scope-buffer=N` to override ring size (default 600). May be deferred if not needed.
- Works alongside `--headless` (server box, no TUI) and TUI mode alike — scope is independent of the dashboard choice. The existing blessed TUI is left untouched.

---

## 9. Companion: feeder simulator (dev convenience)

A tiny script (e.g. `tools/feed.mjs`) that POSTs simulated multi-value packets (random-walk temp/humidity/pressure/gas, occasional drift spike) so the scope can be exercised with no hardware. This is the "M5Stack stand-in" for cyber testing. Optional but recommended to ship together so the scope is demonstrable immediately.
