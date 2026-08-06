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
