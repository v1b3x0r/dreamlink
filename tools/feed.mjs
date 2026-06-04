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
