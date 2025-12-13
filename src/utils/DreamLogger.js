import fs from 'fs';
import path from 'path';

export class DreamLogger {
    constructor(logDir) {
        this.logDir = logDir;
        this.currentFile = path.join(logDir, `session-${Date.now()}.dream`);

        if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });

        // Init File
        fs.writeFileSync(this.currentFile, `// DreamFlow Log Session: ${new Date().toISOString()}\n\n`);
    }

    logEvent(condition, result, probability = 'always') {
        // Format: when X [prob] leadsTo Y
        // E.g. when ground.orz.drift > 5 always leadsTo orz.panic()

        const line = `when ${condition} ${probability} leadsTo ${result}\n`;
        fs.appendFileSync(this.currentFile, line);
    }

    logRaw(text) {
        fs.appendFileSync(this.currentFile, `// ${text}\n`);
    }
}
