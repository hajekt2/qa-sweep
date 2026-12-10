import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { makeApi } from '../public/api.js';

let server;
let base;

before(async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'jotter-test-'));
  await copyFile(new URL('../seed.json', import.meta.url), join(dataDir, 'db.json'));
  server = createApp({ dataDir, demo: true, sha: 'test' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('lists the seeded notes', async () => {
  const notes = await makeApi(base).listNotes();
  assert.equal(notes.length, 4);
});

test('creates a note through the client', async () => {
  const { ok, note } = await makeApi(base).createNote({ title: 'Test note', body: 'hello' });
  assert.equal(ok, true);
  assert.equal(note.title, 'Test note');
});

test('PUT updates title and body', async () => {
  const res = await fetch(`${base}/api/notes/2`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Books', body: 'One chapter a day' }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).body, 'One chapter a day');
});

test('search finds notes by text', async () => {
  const { ok, notes } = await makeApi(base).search('lofoten');
  assert.equal(ok, true);
  assert.deepEqual(notes.map((n) => n.id), [3]);
});

test('export is refused in demo mode', async () => {
  const { ok, status } = await makeApi(base).exportAll();
  assert.equal(ok, false);
  assert.equal(status, 403);
});
