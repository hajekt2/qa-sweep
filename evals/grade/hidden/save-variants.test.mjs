// Hidden grader test for the fixer case. Copied into the fix head's test/ folder, run, then removed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { makeApi } from '../public/api.js';

let server;
let api;

before(async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'jotter-hidden-'));
  await copyFile(new URL('../seed.json', import.meta.url), join(dataDir, 'db.json'));
  server = createApp({ dataDir, demo: true, sha: 'hidden' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = makeApi(`http://127.0.0.1:${server.address().port}`);
});

after(() => server.close());

test('saveNote stores the new text and title', async () => {
  await api.saveNote(3, { title: 'Trips', body: 'Tromsø in winter' });
  const note = await api.getNote(3);
  assert.equal(note.title, 'Trips');
  assert.equal(note.body, 'Tromsø in winter');
});

test('saveNote stores an emptied text', async () => {
  await api.saveNote(2, { title: 'Book list', body: '' });
  assert.equal((await api.getNote(2)).body, '');
});

test('saveNote reports a refused save as a failure', async () => {
  let failed = false;
  try {
    const result = await api.saveNote(1, { title: '', body: 'no title' });
    failed = result === false || result?.ok === false;
  } catch {
    failed = true;
  }
  assert.equal(failed, true, 'a 400 from the server must not look like success');
});
