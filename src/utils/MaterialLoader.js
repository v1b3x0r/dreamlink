import fs from 'fs';
import path from 'path';
import chokidar from 'chokidar';

export class MaterialLoader {
    constructor(world, dashboard) {
        this.world = world;
        this.dashboard = dashboard;
        this.watcher = null;
        this.rules = [];

        // Listen to World Context changes to evaluate rules
        this.world.on('context', (evt) => this.evaluateRules(evt.context));
    }

    watch(dirPath) {
        if (!fs.existsSync(dirPath)) {
            this.dashboard.log(`[Loader] Creating directory: ${dirPath}`);
            fs.mkdirSync(dirPath, { recursive: true });
        }

        this.dashboard.log(`[Loader] Watching ${dirPath} for Dreams...`);

        // Watch .mdm (Definitions) AND .dream (Logic)
        this.watcher = chokidar.watch([
            path.join(dirPath, '*.mdm'),
            path.join(dirPath, '*.dream')
        ], {
            ignored: /^\./,
            persistent: true
        });

        this.watcher
            .on('add', (filePath) => this.loadMaterial(filePath))
            .on('change', (filePath) => this.loadMaterial(filePath));
    }

    loadMaterial(filePath) {
        try {
            const fileName = path.basename(filePath);
            const content = fs.readFileSync(filePath, 'utf-8');
            let type = 'Material';

            if (fileName.endsWith('.dream')) {
                type = 'DreamFlow Logic';
                this.parseDreamFlow(fileName, content);
            } else {
                // LAYER 2: MDM JSON
                JSON.parse(content);
            }

            this.dashboard.addSemanticEvent('Loader', `Absorbed ${type}`, fileName);
            this.dashboard.log(`[Material] Loaded: ${fileName}`);

        } catch (e) {
            this.dashboard.log(`[Loader] Error loading ${filePath}: ${e.message}`);
        }
    }

    parseDreamFlow(fileName, content) {
        const lines = content.split('\n');
        let count = 0;

        // Clear old rules from this file (naive implementation: clear all for now to avoid duplicates)
        // In prod, track rules by filename. For now, we append and user reloads.
        // Better: this.rules = []; // Reset on reload? No, that clears other files.
        // Let's just append for the prototype, assume single file or careful user.

        lines.forEach(line => {
            const clean = line.trim();
            if (!clean || clean.startsWith('//')) return;

            const match = clean.match(/^when\s+(.+?)\s+(?:always|often|sometimes)\s+leadsTo\s+(.+)$/i);

            if (match) {
                const conditionStr = match[1];
                const actionStr = match[2];

                // Parse Condition: parsed as [key, operator, value]
                // Supports: key > val, key < val, key == val
                let opMatch = conditionStr.match(/(.+?)\s*(>|<|==)\s*(.+)/);
                if (opMatch) {
                    this.rules.push({
                        key: opMatch[1].trim(),
                        op: opMatch[2],
                        val: parseFloat(opMatch[3]),
                        action: actionStr.trim(),
                        source: fileName
                    });
                    this.dashboard.log(`   Entangled: ${conditionStr} -> ${actionStr}`);
                    count++;
                }
            }
        });

        if (count > 0) {
            this.dashboard.addSemanticEvent('DreamFlow', 'Compiled', `${count} rules`);
        }
    }

    evaluateRules(context) {
        // Debug: Log context keys to see what we received
        const keys = Object.keys(context).join(', ');
        if (keys) this.dashboard.log(`[Ctx] Received: ${keys}`);

        // Naive Rule Engine
        this.rules.forEach(rule => {
            // Context keys are flat "ground.probe_1.val"
            const contextVal = context[rule.key];

            if (contextVal !== undefined) {
                // Debug: Log value matching
                // this.dashboard.log(`[Rule] Checking ${rule.key}: ${contextVal} ${rule.op} ${rule.val}`);

                let fired = false;
                if (rule.op === '>' && contextVal > rule.val) fired = true;
                if (rule.op === '<' && contextVal < rule.val) fired = true;
                if (rule.op === '==' && contextVal == rule.val) fired = true;

                if (fired) {
                    // ACTION!
                    // Parse action "orz.panic()" -> Entity: orz, Msg: panic()
                    const parts = rule.action.split('.');
                    const entity = parts[0];
                    const msg = parts.slice(1).join('.');

                    this.dashboard.addSemanticEvent(entity, 'Reaction', msg);
                    // Also log to console for visibility
                    this.dashboard.log(`Rule Fired: ${rule.key} triggered ${rule.action}`);
                }
            }
        });
    }
}
