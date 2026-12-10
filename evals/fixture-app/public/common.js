import { t, lang, otherLang } from './i18n.js';
import { makeApi } from './api.js';

export const api = makeApi();

// Header, demo banner and footer shared by both pages.
export async function renderChrome() {
  document.documentElement.lang = lang;
  document.querySelector('#lang').textContent = t('lang.switch');
  document.querySelector('#lang').href = `?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(location.search)), lang: otherLang() })}`;
  const { sha, demo } = await api.version();
  document.querySelector('#banner').hidden = !demo;
  document.querySelector('#banner').textContent = t('demo.banner');
  document.querySelector('#footer').textContent = `Build ${sha.slice(0, 7)} · Last synced just now`;
}
