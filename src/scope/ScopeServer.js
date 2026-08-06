import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Registers the scope UI routes on an existing express app and fans samples
// out to connected browsers over Server-Sent Events.
export class ScopeServer {
    constructor(app, buffer) {
        this.buffer = buffer;
        this.clients = new Set(); // express response objects

        app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'scope.html'));
        });

        app.get('/stream', (req, res) => {
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive'
            });
            // backlog first so the screen is never empty on connect
            this._send(res, { type: 'backlog', channels: this.buffer.getBacklog() });
            this.clients.add(res);
            req.on('close', () => this.clients.delete(res));
        });
    }

    _send(res, payload) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }

    record(sample) {
        this.buffer.record(sample);
        for (const res of this.clients) {
            this._send(res, { type: 'sample', sample });
        }
    }
}
