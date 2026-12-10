import { t } from './i18n.js';
import { api, renderChrome } from './common.js';

const $ = (sel) => document.querySelector(sel);
const id = new URLSearchParams(location.search).get('id');

$('#heading').textContent = t('edit.heading');
$('#save').textContent = t('edit.save');
$('#back').textContent = t('edit.back');
$('#l-title').textContent = t('list.titleField');
$('#l-body').textContent = t('list.bodyField');

const note = await api.getNote(id);
$('#title').value = note.title;
$('#body').value = note.body;

$('#form').onsubmit = async (e) => {
  e.preventDefault();
  $('#status').textContent = '';
  await api.saveNote(id, { title: $('#title').value, body: $('#body').value });
  $('#status').textContent = t('edit.saved');
};

renderChrome();
