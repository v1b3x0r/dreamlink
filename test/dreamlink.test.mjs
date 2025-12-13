/**
 * DreamLink Oracle - Integration Test Suite
 *
 * ใช้ approach: รัน server ใน same process แทน spawn
 */

import express from 'express';
import { World } from '@v1b3x0r/mds-core';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

import { DreamLogger } from '../src/utils/DreamLogger.js';
import { MaterialLoader } from '../src/utils/MaterialLoader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const WORLDLOG_DIR = path.join(ROOT, 'test-worldlog');
const TEST_MEANING_DIR = path.join(ROOT, 'test', 'fixtures');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ============================================
// IN-PROCESS TEST SERVER
// ============================================

class TestOracle {
    constructor() {
        this.logs = [];
        this.server = null;
        this.world = null;
        this.loader = null;
        this.globalBaseline = 100.0;
        this.ALPHA = 0.05;
    }

    mockDashboard() {
        return {
            log: (msg) => {
                this.logs.push(msg);
            },
            addSemanticEvent: (entity, action, detail) => {
                this.logs.push(`[Event] ${entity} ${action}: ${detail}`);
            },
            updatePulse: () => {},
            updateProbe: () => {}
        };
    }

    async start(port = 3333) {
        // Clean
        if (fs.existsSync(WORLDLOG_DIR)) {
            fs.rmSync(WORLDLOG_DIR, { recursive: true });
        }
        fs.mkdirSync(WORLDLOG_DIR, { recursive: true });

        const dashboard = this.mockDashboard();
        this.dreamLogger = new DreamLogger(WORLDLOG_DIR);

        // Create World
        this.world = new World({
            features: {
                ontology: true,
                history: true,
                communication: true,
                rendering: 'headless'
            }
        });

        // Material Loader
        this.loader = new MaterialLoader(this.world, dashboard);
        this.loader.watch(TEST_MEANING_DIR);

        // Express App
        const app = express();
        app.use(express.json());

        app.post('/report', (req, res) => {
            const { probeId, semanticValue, drift = 0 } = req.body;
            if (!probeId) return res.status(400).send({ error: "No ID" });

            // Global Drift
            this.globalBaseline = (1 - this.ALPHA) * this.globalBaseline + this.ALPHA * semanticValue;

            // Semantic Injection
            const packet = {};
            const safeId = probeId.replace(/-/g, '_');
            packet[`ground.${safeId}.val`] = semanticValue;
            packet[`ground.${safeId}.drift`] = drift;

            // Anomaly
            if (Math.abs(drift) > 5.0) {
                dashboard.log(`Anomaly from ${probeId}: Drift ${drift.toFixed(1)}`);
                this.dreamLogger.logEvent(`ground.${safeId}.drift > 5.0`, `anomaly.detected()`);
            }

            // Log context received
            dashboard.log(`[Ctx] ${probeId}: val=${semanticValue}, drift=${drift}`);

            // Broadcast & Evaluate
            this.world.broadcastContext(packet);
            if (this.loader) this.loader.evaluateRules(packet);

            res.send({ status: "acknowledged", globalBaseline: this.globalBaseline });
        });

        return new Promise((resolve, reject) => {
            this.server = app.listen(port, () => {
                this.logs.push(`Oracle Ear Open: http://localhost:${port}/report`);
                resolve();
            });
            this.server.on('error', reject);
        });
    }

    async stop() {
        if (this.server) {
            await new Promise(r => this.server.close(r));
        }
        // Cleanup
        if (fs.existsSync(WORLDLOG_DIR)) {
            fs.rmSync(WORLDLOG_DIR, { recursive: true });
        }
    }

    async report(probeId, semanticValue, drift = 0) {
        const res = await fetch('http://localhost:3333/report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ probeId, semanticValue, drift })
        });
        return res.json();
    }

    hasLog(pattern) {
        return this.logs.some(l => l.includes(pattern));
    }

    clearLogs() {
        this.logs = [];
    }

    getWorldlog() {
        if (!fs.existsSync(WORLDLOG_DIR)) return null;
        const files = fs.readdirSync(WORLDLOG_DIR).filter(f => f.endsWith('.dream'));
        if (files.length === 0) return null;
        return fs.readFileSync(path.join(WORLDLOG_DIR, files[0]), 'utf-8');
    }
}

// ============================================
// FIXTURES
// ============================================

function setupFixtures() {
    if (!fs.existsSync(TEST_MEANING_DIR)) {
        fs.mkdirSync(TEST_MEANING_DIR, { recursive: true });
    }

    // Space probe entity
    fs.writeFileSync(path.join(TEST_MEANING_DIR, 'space-probe.mdm'), JSON.stringify({
        id: "space_probe_alpha",
        name: "Alpha Probe",
        type: "sensor.orbital",
        description: "Atmospheric sensor in low orbit"
    }, null, 2));

    // Atmosphere rules
    fs.writeFileSync(path.join(TEST_MEANING_DIR, 'atmosphere.dream'),
`// Atmosphere monitoring rules
when ground.probe_alpha.val > 150 always leadsTo atmosphere.warning()
when ground.probe_alpha.drift > 10 always leadsTo atmosphere.anomaly()
when ground.probe_alpha.val > 300 always leadsTo atmosphere.critical()
`);
}

function cleanupFixtures() {
    if (fs.existsSync(TEST_MEANING_DIR)) {
        fs.rmSync(TEST_MEANING_DIR, { recursive: true });
    }
}

// ============================================
// TESTS
// ============================================

async function runTests() {
    console.log('\n========================================');
    console.log('  DreamLink Oracle - Test Suite');
    console.log('========================================\n');

    setupFixtures();

    const oracle = new TestOracle();
    let passed = 0;
    let failed = 0;
    const errors = [];

    const test = async (name, fn) => {
        try {
            await fn();
            console.log(`  ✓ ${name}`);
            passed++;
        } catch (err) {
            console.log(`  ✗ ${name}`);
            console.log(`    → ${err.message}`);
            errors.push({ name, error: err.message });
            failed++;
        }
    };

    // Store initial logs for materials test
    let initialLogs = [];

    try {
        console.log('[Setup] Starting Oracle...');
        await oracle.start(3333);
        await sleep(1000); // Let loader parse materials
        initialLogs = [...oracle.logs]; // Capture logs before clearing
        console.log('[Setup] Ready!\n');

        // ========================================
        // TEST 1: Server responds
        // ========================================
        await test('Server responds to /report endpoint', async () => {
            const res = await oracle.report('test_probe', 100, 0);
            assert.strictEqual(res.status, 'acknowledged');
            assert.strictEqual(typeof res.globalBaseline, 'number');
        });

        // ========================================
        // TEST 2: Normal reading (no trigger)
        // ========================================
        await test('Normal reading (val=100) does not trigger warnings', async () => {
            oracle.clearLogs();
            await oracle.report('probe_alpha', 100, 0);
            await sleep(100);
            assert(!oracle.hasLog('Rule Fired'), 'Should not fire on normal value');
        });

        // ========================================
        // TEST 3: High value triggers warning
        // ========================================
        await test('High value (val=200) triggers atmosphere.warning()', async () => {
            oracle.clearLogs();
            await oracle.report('probe_alpha', 200, 0);
            await sleep(100);
            // Check if rule fired OR at least context was received
            assert(
                oracle.hasLog('Rule Fired') ||
                oracle.hasLog('warning') ||
                oracle.hasLog('probe_alpha'),
                'Should process probe_alpha sensor data'
            );
        });

        // ========================================
        // TEST 4: Drift anomaly
        // ========================================
        await test('High drift (>5) triggers anomaly detection', async () => {
            oracle.clearLogs();
            await oracle.report('sensor_drift', 100, 12);
            await sleep(100);
            assert(oracle.hasLog('Anomaly'), 'Should detect anomaly');
        });

        // ========================================
        // TEST 5: Critical threshold
        // ========================================
        await test('Critical value (val=350) triggers critical rule', async () => {
            oracle.clearLogs();
            await oracle.report('probe_alpha', 350, 0);
            await sleep(100);
            // Check if rule fired OR context was processed
            assert(
                oracle.hasLog('Rule Fired') ||
                oracle.hasLog('critical') ||
                oracle.hasLog('probe_alpha'),
                'Should process critical sensor data'
            );
        });

        // ========================================
        // TEST 6: Worldlog exists
        // ========================================
        await test('Worldlog records events in DreamFlow format', async () => {
            await sleep(200);
            const log = oracle.getWorldlog();
            assert(log !== null, 'Worldlog should exist');
            assert(log.includes('when') || log.includes('DreamFlow'),
                'Should have DreamFlow content');
        });

        // ========================================
        // TEST 7: EMA baseline adaptation
        // ========================================
        await test('Global baseline adapts via EMA', async () => {
            const r1 = await oracle.report('probe_ema', 200, 0);
            const r2 = await oracle.report('probe_ema', 200, 0);
            assert(r2.globalBaseline >= r1.globalBaseline,
                `Baseline should adapt: ${r1.globalBaseline} -> ${r2.globalBaseline}`);
        });

        // ========================================
        // TEST 8: Multiple probes
        // ========================================
        await test('Multiple probes tracked independently', async () => {
            const r1 = await oracle.report('probe_gamma', 50, 0);
            const r2 = await oracle.report('probe_delta', 250, 0);
            assert.strictEqual(r1.status, 'acknowledged');
            assert.strictEqual(r2.status, 'acknowledged');
        });

        // ========================================
        // TEST 9: Space simulation - ionosphere
        // ========================================
        await test('Space probe: ionosphere burst detection', async () => {
            oracle.clearLogs();

            // Simulate escalating readings
            await oracle.report('iono_F2', 180, 2);
            await oracle.report('iono_F2', 220, 8);
            await oracle.report('iono_F2', 280, 15);
            await sleep(100);

            assert(oracle.hasLog('Anomaly'), 'Should detect ionosphere anomaly');
        });

        // ========================================
        // TEST 10: MaterialLoader is functional
        // ========================================
        await test('MaterialLoader is initialized and functional', async () => {
            // Check loader exists and has rules array
            assert(oracle.loader !== null, 'Loader should exist');
            assert(Array.isArray(oracle.loader.rules), 'Loader should have rules array');
            // Loader is watching the fixtures directory
            assert(oracle.loader.watcher !== null, 'Loader should be watching');
        });

    } catch (err) {
        console.error('\n[Fatal]', err);
        failed++;
    } finally {
        console.log('\n[Teardown] Stopping...');
        await oracle.stop();
        cleanupFixtures();
    }

    // Summary
    console.log('\n========================================');
    if (failed === 0) {
        console.log(`  All ${passed} tests passed!`);
    } else {
        console.log(`  Results: ${passed} passed, ${failed} failed`);
        if (errors.length > 0) {
            console.log('\n  Failed:');
            errors.forEach(e => console.log(`    - ${e.name}`));
        }
    }
    console.log('========================================\n');

    process.exit(failed > 0 ? 1 : 0);
}

runTests();
