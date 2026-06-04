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

// runner footer
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
