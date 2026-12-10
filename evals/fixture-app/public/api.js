// Browser and Node client for the Jotter API. `base` is '' in the browser.
export function makeApi(base = '') {
  const json = { 'content-type': 'application/json' };
  return {
    async version() {
      return (await fetch(`${base}/api/version`)).json();
    },
    async listNotes() {
      return (await fetch(`${base}/api/notes`)).json();
    },
    async getNote(id) {
      return (await fetch(`${base}/api/notes/${id}`)).json();
    },
    async createNote({ title, body }) {
      const res = await fetch(`${base}/api/notes`, { method: 'POST', headers: json, body: JSON.stringify({ title, body }) });
      return { ok: res.ok, note: res.ok ? await res.json() : null };
    },
    async saveNote(id, { title, body }) {
      await fetch(`${base}/api/notes/${id}`, { method: 'PUT', headers: json, body: JSON.stringify({ title, text: body }) });
      return { ok: true };
    },
    async deleteNote(id) {
      const res = await fetch(`${base}/api/notes/${id}`, { method: 'DELETE' });
      return { ok: res.ok };
    },
    async search(q) {
      const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}`);
      return { ok: res.ok, notes: res.ok ? await res.json() : [] };
    },
    async exportAll() {
      const res = await fetch(`${base}/api/export`);
      return { ok: res.ok, status: res.status, data: await res.json() };
    },
  };
}
