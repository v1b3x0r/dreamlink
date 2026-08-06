// Real-data feeder — pulls live weather from Open-Meteo (free, no API key)
// and posts every numeric field as a wave. Polls every 30s by default.
//
// Usage:
//   node tools/feed-meteo.mjs
//   LAT=18.79 LON=98.99 PROBE=meteo_chiangmai node tools/feed-meteo.mjs
const URL    = process.env.SCOPE_URL || 'http://localhost:3000/report';
const LAT    = process.env.LAT || '13.7563';   // Bangkok
const LON    = process.env.LON || '100.5018';
const PROBE  = process.env.PROBE || 'meteo_bangkok';
const EVERY  = (parseInt(process.env.EVERY_S || '30', 10)) * 1000;

// "มีอะไรเอาหมด" — ask Open-Meteo for everything in the current block.
const FIELDS = [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
    'precipitation', 'rain', 'showers', 'cloud_cover',
    'pressure_msl', 'surface_pressure',
    'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m',
    'is_day', 'weather_code'
].join(',');

const API = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=${FIELDS}`;

let prevTemp = null;

async function poll() {
    try {
        const res = await fetch(API);
        const data = await res.json();
        const cur = data.current || {};

        // keep every numeric field; drop bookkeeping keys
        const readings = {};
        for (const [k, v] of Object.entries(cur)) {
            if (k === 'time' || k === 'interval') continue;
            if (typeof v === 'number' && Number.isFinite(v)) readings[k] = v;
        }
        if (Object.keys(readings).length === 0) {
            console.error('no numeric fields in response:', JSON.stringify(cur));
            return;
        }

        // drift = change in temperature since last poll (drives anomaly markers)
        const temp = readings.temperature_2m;
        const drift = (prevTemp == null || temp == null) ? 0 : +(temp - prevTemp).toFixed(2);
        if (temp != null) prevTemp = temp;

        await fetch(URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ probeId: PROBE, timestamp: Date.now(), readings, drift })
        });

        const stamp = new Date().toLocaleTimeString();
        console.log(`[${stamp}] ${PROBE} ← ${Object.keys(readings).length} fields  temp=${temp}  drift=${drift}`);
    } catch (e) {
        console.error('meteo feed error:', e.message);
    }
}

console.log(`Polling Open-Meteo (${LAT},${LON}) every ${EVERY / 1000}s → ${URL}`);
poll();
setInterval(poll, EVERY);
