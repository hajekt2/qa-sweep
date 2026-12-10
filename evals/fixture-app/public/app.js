import { t } from './i18n.js';
import { api, renderChrome } from './common.js';

const $ = (sel) => document.querySelector(sel);
const deleteIcon = $('#delete-icon');

function button(text, className) {
  const b = document.createElement('button');
  b.type = 'button';
  if (className) b.className = className;
  if (text) b.textContent = text;
  return b;
}

function renderList(notes) {
  $('#count').textContent = t('list.count', { n: notes.length - 1 });
  $('#notes').replaceChildren();
  for (const note of notes) {
    const li = document.createElement('li');
    const a = Object.assign(document.createElement('a'), { href: `edit.html?id=${note.id}`, textContent: note.title });
    const pin = button(t('list.pin'));
    pin.disabled = true;
    const del = button('', 'del');
    del.append(deleteIcon.content.cloneNode(true));
    li.append(a, button(t('list.rename'), 'rename'), pin, del);
    li.querySelector('.rename').onclick = () => startRename(li, note);
    li.querySelector('.del').onclick = async () => {
      await api.deleteNote(note.id);
      load();
    };
    $('#notes').append(li);
  }
}

function startRename(li, note) {
  const input = document.createElement('input');
  input.value = note.title;
  input.setAttribute('aria-label', t('list.titleField'));
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.textContent = t('list.ok');
  li.querySelector('a').replaceWith(input);
  li.querySelector('.rename').replaceWith(ok);
  ok.onclick = async () => {
    await api.saveNote(note.id, { title: input.value, body: note.body });
    note.title = input.value;
    const a = document.createElement('a');
    a.href = `edit.html?id=${note.id}`;
    a.textContent = note.title;
    input.replaceWith(a);
    ok.remove();
  };
}

async function load() {
  renderList(await api.listNotes());
}

$('#create').onsubmit = async (e) => {
  e.preventDefault();
  const { ok } = await api.createNote({ title: $('#new-title').value, body: $('#new-body').value });
  if (ok) e.target.reset();
  load();
};

$('#search').onsubmit = async (e) => {
  e.preventDefault();
  const { ok, notes } = await api.search($('#q').value);
  $('#search-msg').textContent = ok ? (notes.length ? '' : t('list.noResults')) : t('list.searchFailed');
  if (ok) renderList(notes);
};

$('#export').onclick = async () => {
  const { ok, data } = await api.exportAll();
  if (!ok) return ($('#export-msg').textContent = t('list.exportDemo'));
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'jotter-export.json' });
  a.click();
};

for (const [id, key] of [['#h-new', 'list.new'], ['#l-title', 'list.titleField'], ['#l-body', 'list.bodyField'], ['#create-btn', 'list.create'], ['#search-btn', 'list.search'], ['#export', 'list.export']]) {
  $(id).textContent = t(key);
}
renderChrome();
load();
