#!/usr/bin/env node

// === GLOBAL ERROR HANDLERS (must be first) ===
process.on('uncaughtException', (err) => {
    // Try to restore terminal before logging
    process.stdout.write('\x1b[?1049l'); // Exit alternate screen
    process.stdout.write('\x1b[?25h');   // Show cursor
    console.error('\n[FATAL] Uncaught Exception:', err);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    process.stdout.write('\x1b[?1049l');
    process.stdout.write('\x1b[?25h');
    console.error('\n[FATAL] Unhandled Rejection:', reason);
    process.exit(1);
});

import express from 'express';
import { World } from '@v1b3x0r/mds-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

import { DreamLogger } from './utils/DreamLogger.js';
import { MaterialLoader } from './utils/MaterialLoader.js';
import { SignalBuffer } from './scope/SignalBuffer.js';
import { ScopeServer } from './scope/ScopeServer.js';

// === CLI ARGS ===
const args = process.argv.slice(2);
const MEANING_DIR = args.find(a => a.startsWith('--materials='))?.split('=')[1] || './meaning';
const LOG_DIR = args.find(a => a.startsWith('--export='))?.split('=')[1] || './worldlog';
const IS_HEADLESS = args.includes('--headless');
const SCOPE_ENABLED = args.includes('--scope');
const SCOPE_CAP = parseInt(args.find(a => a.startsWith('--scope-buffer='))?.split('=')[1] || '600', 10);

// Debug logs (uncomment for troubleshooting)
// console.log(`[DEBUG] Index.js loaded. Headless=${IS_HEADLESS}`);

// Ensure Log Dir
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

// === MAIN ENTRY POINT ===
let loader; // Declare loader at module scope

(async () => {
    try {
        // 1. SETUP UI OR MOCK
        let dashboard;

        if (IS_HEADLESS) {
            console.log("[System] Running in HEADLESS mode (No TUI)");
            dashboard = {
                log: (msg) => console.log(`[Log] ${msg}`),
                addSemanticEvent: (entity, action, detail) => console.log(`[Event] ${entity} ${action}: ${detail}`),
                updatePulse: () => { },
                updateProbe: () => { }
            };
        } else {
            // Dynamic Import to avoid blessed side-effects in headless mode
            const { Dashboard } = await import('./ui/Dashboard.js');
            dashboard = new Dashboard();
            dashboard.log("[System] Igniting World Engine...");
        }

        const dreamLogger = new DreamLogger(LOG_DIR);

        // 2. SETUP WORLD
        // Defer a bit to let UI render if TUI mode
        if (!IS_HEADLESS) await new Promise(r => setTimeout(r, 100));

        const world = new World({
            features: {
                ontology: true,
                history: true,
                communication: true,
                rendering: 'headless'
            }
        });

        // MDS Semantic Bridge
        world.logger.subscribe((entry) => {
            if (entry.text) {
                const parts = entry.text.split(':');
                const entity = parts.length > 1 ? parts[0] : 'World';
                const msg = parts.length > 1 ? parts.slice(1).join(':') : parts[0];
                dashboard.addSemanticEvent(entity, 'says', msg.trim());
                dashboard.log(`[MDS] ${entry.text}`);
                dreamLogger.logEvent(`${entity}.act`, `say("${msg.trim()}")`);
            }
        });

        // 3. RELOADER
        loader = new MaterialLoader(world, dashboard);
        loader.watch(MEANING_DIR);

        if (!IS_HEADLESS) dashboard.log("[System] World is Alive! ");

        // 4. SNAPSHOTS (Only TUI)
        if (!IS_HEADLESS && dashboard.screen) {
            dashboard.screen.key(['s'], () => {
                const snapshotPath = path.join(LOG_DIR, `snapshot-${Date.now()}.json`);
                fs.writeFileSync(snapshotPath, JSON.stringify({ timestamp: Date.now(), notes: "Snapshot" }));
                dashboard.log(`Snapshot saved to ${snapshotPath}`);
                dreamLogger.logRaw(`User saved snapshot: ${snapshotPath}`);
            });
        }

        // 5. TICK LOOP
        let tickCount = 0;
        let globalBaseline = 100.0;
        const ALPHA = 0.05;

        setInterval(() => {
            const start = Date.now();
            // 5.1 Step the World
            world.tick(0.1);
            tickCount++;

            // 5.2 Pulse the UI
            const duration = Date.now() - start;
            dashboard.updatePulse(tickCount, duration, globalBaseline, 'Stable');
        }, 100);

        // 6. PHYSICAL SENSOR BRIDGE
        const app = express();
        const PORT = 3000;
        app.use(express.json());

        let scopeServer = null;
        if (SCOPE_ENABLED) {
            const signalBuffer = new SignalBuffer({ capacity: SCOPE_CAP });
            scopeServer = new ScopeServer(app, signalBuffer);
            dashboard.log(`[Scope] Signal Scope enabled (buffer=${SCOPE_CAP}). Open http://localhost:${PORT}/`);
        }

        app.post('/report', (req, res) => {
            const { probeId, timestamp, semanticValue, localBaseline, drift, readings } = req.body;
            if (!probeId) return res.status(400).send({ error: "No ID" });

            // A. Visual Update
            dashboard.updateProbe(probeId, semanticValue, localBaseline, drift);

            // B. Global Drift
            globalBaseline = (1 - ALPHA) * globalBaseline + ALPHA * semanticValue;

            // C. Semantic Injection
            const packet = {};
            const safeId = probeId.replace(/-/g, '_');
            packet[`ground.${safeId}.val`] = semanticValue;
            packet[`ground.${safeId}.drift`] = drift;

            // Anomaly
            if (Math.abs(drift) > 5.0) {
                dashboard.log(`Anomaly from ${probeId}: Drift ${drift.toFixed(1)}`);
                dreamLogger.logEvent(`ground.${safeId}.drift > 5.0`, `anomaly.detected()`);
            }

            // Broadcast
            world.broadcastContext(packet);

            // DIRECT RUNTIME TRIGGER (Bypass World Event Bus to ensure speed/reliability)
            if (loader) loader.evaluateRules(packet);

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

            res.send({ status: "acknowledged", globalBaseline });
        });

        app.listen(PORT, () => {
            // Find local IP for UX convenience
            let ip = 'localhost';
            try {
                const nets = os.networkInterfaces();
                for (const name of Object.keys(nets)) {
                    for (const net of nets[name]) {
                        if (net.family === 'IPv4' && !net.internal) {
                            ip = net.address;
                            break;
                        }
                    }
                    if (ip !== 'localhost') break;
                }
            } catch (e) { }

            const url = `http://${ip}:${PORT}/report`;
            dashboard.log(`Oracle Ear Open: ${url}`);

            // Update Window Title if possible
            if (!IS_HEADLESS && dashboard.screen) {
                dashboard.screen.title = `GroundSense | ${url}`;
                dashboard.screen.render();
            }
        });

        // Graceful shutdown
        const shutdown = () => {
            dashboard.log('[System] Shutting down...');
            if (dashboard.destroy) dashboard.destroy();
            process.exit(0);
        };

        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);

    } catch (err) {
        console.error("[FATAL] Oracle Crashed:", err);
        process.exit(1);
    }
})();
