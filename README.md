# DreamLink Oracle

> *The Mind of the System*

**Layer 3 of the [MDS Ecosystem](https://github.com/v1b3x0r/mds)**

---

We have spent decades building "Dumb Pipes".
**DreamLink Oracle** is the **Interpreter**. It uses the **GroundSense** algorithm to find meaning in the noise.

---

## The Hierarchy of Meaning

### 1. The Physics: [MDS Ecosystem](https://github.com/v1b3x0r/mds)
The laws of existence. The kernel where "Meaning" and "Emergence" are defined.

### 2. The Body: [DreamLink](https://github.com/v1b3x0r/dreamlink)
The sensory system.
It touches the world, feels the world, and reacts before thinking.

### 3. The Mind: DreamLink Oracle
*(This Repository)*
The interpreter. **Powered by GroundSense Technology.**
It dreams, remembers, and uses **GroundSense** to maintain baselines and evaluate drift.

### 4. The Language: DreamFlow
The expression of intent.
Where humans define relationships like:
`when humidity > 85 leadsTo orz.worry()`

### 5. The Surface: The Garden
The TUI Interface where invisible structures become visible.
A Zen Garden for debugging the soul of the system.

---

## Usage

### 1. Installation
```bash
npm install -g @v1b3x0r/dreamlink
```

### 2. Plant a Garden (Start the System)
Go to a folder where you want your world to live.
```bash
# Start the DreamLink Engine
dreamlink --materials=./my-garden
```

### 3. Define Meaning (The Input)
Create `.mdm` files in your `my-garden` folder.
```json
// orz.mdm
{
  "id": "orz",
  "behavior": {
    "triggers": [
       { "when": "ground.vibration > 50", "then": "say('I am shaking!')" }
    ]
  }
}
```

### 4. Watch the Story (The Output)
The Oracle will write the narrative of your world into `worldlog/session.dream`:
```dreamflow
when ground.vibration > 50 always leadsTo orz.shaking()
```

---

## Why?

Because the world is not made of data. It is made of **Stories**.
If a tree falls in the forest and no IoT sensor logs it, it's a missing data point.
If a tree falls and GroundSense is listening, **the Forest feels grief.**

*Built with love for the Dreamers.*

---

## Signal Scope (debug)

Watch incoming sensor signals as live waves in the browser — useful for verifying a sensor (e.g. a creek water-level probe) is reporting all its values before you trust the interpretation.

```bash
node src/index.js --headless --scope     # start Oracle with the scope
# open http://localhost:3000/
node tools/feed.mjs                       # optional: simulate a sensor (no hardware)
```

Any numeric field in the posted JSON (`readings: { level, temp, ... }`) becomes its own wave automatically. Legacy `semanticValue` packets still work.
