import blessed from 'blessed';
import contrib from 'blessed-contrib';

export class Dashboard {
    constructor() {
        this.destroyed = false;

        try {
            this.screen = blessed.screen({
                smartCSR: true,
                title: 'GroundSense: The Semantic Gardener',
                fullUnicode: true,
                autoPadding: true,
                warnings: false
            });

            // Handle screen errors
            this.screen.on('error', (err) => {
                console.error('[Dashboard] Screen error:', err);
            });

            // 1. Header (World Pulse) [2 rows]
            this.headerBox = blessed.box({
                parent: this.screen,
                top: 0, left: 0, width: '100%', height: 3,
                tags: true,
                style: { border: { type: "line", fg: "white" } },
                content: '{center}Initializing World...{/center}'
            });

            // 2. Main Grid for Planes
            // LEFT: Physical Plane (50%)
            this.physicalBox = contrib.table({
                parent: this.screen,
                top: 3, left: 0, width: '50%', height: '50%',
                label: ' Physical Plane (Sensors) ',
                keys: true,
                fg: 'white',
                columnSpacing: 2,
                columnWidth: [10, 8, 8, 10],
                border: { type: "line", fg: "blue" }
            });

            // RIGHT: Semantic Plane (50%)
            this.semanticList = blessed.list({
                parent: this.screen,
                top: 3, left: '50%', width: '50%', height: '50%',
                label: ' Semantic Plane (Meaning) ',
                tags: true,
                scrollable: true,
                border: { type: "line", fg: "magenta" },
                style: { selected: { bg: 'magenta' } }
            });

            // 3. Bottom: Timeline / World Log
            this.logBox = contrib.log({
                parent: this.screen,
                top: '53%', left: 0, width: '100%', height: '47%',
                label: ' Timeline (World Stream) ',
                fg: "green",
                border: { type: "line", fg: "green" }
            });

            // State
            this.probes = {};
            this.semanticEvents = [];

            // Keybindings
            this.screen.key(['escape', 'q', 'C-c'], () => {
                this.destroy();
                process.exit(0);
            });

            // Initial render
            this.safeRender();

        } catch (err) {
            console.error('[Dashboard] Failed to initialize:', err);
            throw err;
        }
    }

    // Safe render wrapper
    safeRender() {
        try {
            if (this.screen && !this.destroyed) {
                this.screen.render();
            }
        } catch (err) {
            console.error('[Dashboard] Render error:', err);
        }
    }

    // Cleanup
    destroy() {
        this.destroyed = true;
        try {
            if (this.screen) {
                this.screen.destroy();
            }
        } catch (err) {
            // Ignore cleanup errors
        }
    }

    // UPDATE: Header Pulse
    updatePulse(tick, tickTime, globalBaseline, entropy = 'Low') {
        if (this.destroyed) return;
        try {
            const content = `{center}Tick: ${tick} | Time: ${tickTime}ms | GlobalBase: ${globalBaseline.toFixed(2)} | Entropy: ${entropy}{/center}`;
            this.headerBox.setContent(content);
            this.safeRender();
        } catch (err) {
            // Ignore update errors
        }
    }

    // UPDATE: Physical Plane
    updateProbe(id, val, localBase, drift) {
        if (this.destroyed) return;
        try {
            this.probes[id] = { val, localBase, drift };

            const data = Object.keys(this.probes).map(k => {
                const p = this.probes[k];
                const val = p.val != null ? Number(p.val) : 0;
                const base = p.localBase != null ? Number(p.localBase) : 0;
                const drift = p.drift != null ? Number(p.drift) : 0;

                let driftStr = drift.toFixed(1);
                if (Math.abs(drift) > 5) driftStr = `! ${driftStr} !`;

                return [k, val.toFixed(1), base.toFixed(1), driftStr];
            });

            this.physicalBox.setData({ headers: ['ID', 'Val', 'Base', 'Drift'], data });
            this.safeRender();
        } catch (err) {
            // Ignore update errors
        }
    }

    // UPDATE: Semantic Plane
    addSemanticEvent(entity, action, detail) {
        if (this.destroyed) return;
        try {
            const time = new Date().toLocaleTimeString().split(' ')[0];
            const line = `{gray-fg}[${time}]{/} {bold}${entity}{/}: ${action} {cyan-fg}"${detail}"{/}`;

            this.semanticEvents.unshift(line);
            if (this.semanticEvents.length > 20) this.semanticEvents.pop();

            this.semanticList.setItems(this.semanticEvents);
            this.safeRender();
        } catch (err) {
            // Ignore update errors
        }
    }

    // UPDATE: Timeline
    log(msg, type = 'info') {
        if (this.destroyed) return;
        try {
            this.logBox.log(msg);
            this.safeRender();
        } catch (err) {
            // Ignore log errors
        }
    }
}
