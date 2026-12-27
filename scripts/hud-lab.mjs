import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, fixtures } from './hud-preview/fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(here, '../.site-assets');
const port = Number(process.argv[2] ?? 3017);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp',
  '.png': 'image/png', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
let fixture;

async function serve(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (pathname === '/__hud-state') {
    let result;
    if (req.method === 'POST' && fixture) {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
        if (chunks.length > 8 || chunks.reduce((n, value) => n + value.length, 0) > 8192) {
          res.writeHead(413).end();
          return;
        }
      }
      const { action, ...fields } = JSON.parse(Buffer.concat(chunks).toString());
      fixture.command(action, fields);
      result = fixture.snapshot();
    } else if (req.method === 'GET') {
      fixture = createFixture(searchParams.get('state'));
      result = fixture?.snapshot();
    }
    res.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(result ?? { error: 'Unknown preview state' }));
    return;
  }
  if (pathname === '/__hud-options.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('export const option=' + JSON.stringify(fixtures));
    return;
  }
  const file = pathname === '/' ? resolve(here, 'hud-preview/index.html') :
    pathname === '/__hud-client.js' ? resolve(here, 'hud-preview/client.js') :
      resolve(publicRoot, '.' + decodeURIComponent(pathname));
  if (!file.startsWith(publicRoot + sep) && !file.startsWith(resolve(here, 'hud-preview') + sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error('Not a file');
  } catch {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

createServer((req, res) => serve(req, res).catch(() => {
  if (!res.headersSent) res.writeHead(409);
  res.end();
})).listen(port, '127.0.0.1', () => console.log(`HUD Lab available at http://127.0.0.1:${port}`));
