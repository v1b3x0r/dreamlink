# dreamlink — CLAUDE.md (orientation)

> **For future visitors / Claude sessions stumbling here:** this repo is not yet integrated into HomeLog. Read this if you want to understand WHY it's parked here and WHEN it will activate.

---

## What this repo is (today)

**DreamLink Oracle** = the "Mind" layer of the MDS ecosystem.

- **Layer 3** of the MDS stack (see `README.md` for the full hierarchy: Physics → Body → **Mind** → Language → Surface)
- **Role:** raw sensor noise → interpreted meaning → DreamFlow events
- **Powered by:** GroundSense algorithm (maintains baselines, evaluates drift over time)
- **Tech:** Node.js (`package.json`, `src/`, `meaning/`, `test/`)

Currently runs **independently** of HomeLog. Standalone interpreter.

---

## Where it sits in the bigger picture

```
[Sensors: ESP32 / Shelly / weather / etc.]
        ↓ raw signal
[DreamLink Oracle / GroundSense]      ← THIS REPO
        ↓ DreamFlow events
[MDS world.broadcastContext()]
        ↓ semantic bus
[Subscribers in the MDS world]
```

DreamLink is the **bridge between dumb pipes (sensors) and the meaning layer (MDS world)**. Without it, sensor signals have no semantic interpretation that MDS can broadcast.

---

## Future connection to HomeLog (post-sprint, Pi version)

**Today (online-first):**
HomeLog runs `homelog-watchdog` (FastAPI, cloud-side) as the meaning-maker. Sensors → watchdog → policy → notify. No DreamFlow emission, no MDS broadcast.

**Future intent (offline-first Pi version):**
When HomeLog ships to market and starts running on Pi hardware, the meaning pipeline shifts:

```
HomeLog sensors (Shelly door, weather, etc.)
        ↓
DreamLink (this repo) — runs on Pi, offline
        ↓ DreamFlow events
MDS world.broadcastContext() — also on Pi
```

This repo is **parked here in anticipation** of that integration. **Not connected today.** The related-but-different bridge skill `mds-homelog-integration` assumes an online MDS — the offline Pi pattern via DreamLink is a separate future bridge.

---

## Sequencing

- **HomeLog 14-day Access Core Loop sprint** (current) → DreamLink remains untouched.
- **After HomeLog ships to market** → Pi version planning begins; DreamLink starts being wired into HomeLog's sensor pipeline.
- **Bridge skill candidate:** `dreamlink-homelog-integration` — does NOT exist yet; create when integration starts.

---

## When to actually open this repo

- Working on DreamLink internals (GroundSense algorithm, interpretation logic, `meaning/`)
- Planning the Pi / offline-first HomeLog version
- Cross-checking how MDS expects DreamFlow events (read alongside `../mds/CLAUDE.md`)

Otherwise: this repo is in a **quiet state**. The root `../CLAUDE.md` (workspace index) is enough orientation.
