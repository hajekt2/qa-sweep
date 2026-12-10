// Jotter: a tiny notes app. Node stdlib only.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = dirname(fileURLToPath(import.meta.url));
const publicDir = join(appDir, 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function buildSha() {
  if (process.env.BUILD_SHA) return process.env.BUILD_SHA;
  try {
    return execFileSync('git', ['-C', appDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

export function createApp({ dataDir, demo = true, sha = buildSha() }) {
  const dbFile = join(dataDir, 'db.json');
  const load = async () => JSON.parse(await readFile(dbFile, 'utf8'));
  const save = (db) => writeFile(dbFile, JSON.stringify(db, null, 2));

  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    try {
      if (path === '/api/version') return send(res, 200, { sha, demo });
      if (path === '/api/notes' && req.method === 'GET') return send(res, 200, (await load()).notes);
      if (path === '/api/notes' && req.method === 'POST') {
        const { title, body = '' } = await readJson(req);
        if (!title) return send(res, 400, { error: 'title is required' });
        const db = await load();
        const note = { id: db.nextId++, title, body, updated: new Date().toISOString() };
        db.notes.unshift(note);
        await save(db);
        return send(res, 201, note);
      }
      const m = path.match(/^\/api\/notes\/(\d+)$/);
      if (m) {
        const db = await load();
        const note = db.notes.find((n) => n.id === Number(m[1]));
        if (!note) return send(res, 404, { error: 'note not found' });
        if (req.method === 'GET') return send(res, 200, note);
        if (req.method === 'DELETE') {
          db.notes = db.notes.filter((n) => n !== note);
          await save(db);
          return send(res, 204, {});
        }
        if (req.method === 'PUT') {
          const input = await readJson(req);
          if (typeof input.body !== 'string') return send(res, 400, { error: 'missing field: body' });
          if (!input.title) return send(res, 400, { error: 'title is required' });
          Object.assign(note, { title: input.title, body: input.body, updated: new Date().toISOString() });
          await save(db);
          return send(res, 200, note);
        }
      }
      if (path === '/api/search') {
        const q = url.searchParams.get('q') || undefined;
        const needle = q.toLowerCase();
        const notes = (await load()).notes;
        return send(res, 200, notes.filter((n) => (n.title + ' ' + n.body).toLowerCase().includes(needle)));
      }
      if (path === '/api/export') {
        if (demo) return send(res, 403, { error: 'export disabled in demo mode' });
        return send(res, 200, await load());
      }
      if (path.startsWith('/api/')) return send(res, 404, { error: 'not found' });

      const file = normalize(join(publicDir, path === '/' ? 'index.html' : path));
      if (!file.startsWith(publicDir)) return send(res, 403, { error: 'forbidden' });
      const content = await readFile(file).catch(() => null);
      if (!content) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      res.end(content);
    } catch (err) {
      console.error(err);
      send(res, 500, { error: String(err) });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  const host = process.env.HOST ?? '127.0.0.1';
  const dataDir = process.env.DATA_DIR ?? join(appDir, 'data');
  const demo = process.env.DEMO_MODE !== '0';
  createApp({ dataDir, demo }).listen(port, host, () => {
    console.log(`jotter listening on http://${host}:${port} (demo=${demo}, sha=${buildSha()})`);
  });
}
