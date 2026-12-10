// UI strings. Supported languages: en, nb.
const strings = {
  en: {
    'app.title': 'Jotter',
    'list.count': '{n} notes',
    'list.new': 'New note',
    'list.titleField': 'Title',
    'list.bodyField': 'Text',
    'list.create': 'Create',
    'list.rename': 'Rename',
    'list.ok': 'OK',
    'list.pin': 'Pin (coming soon)',
    'list.search': 'Search',
    'list.searchFailed': 'Search failed',
    'list.noResults': 'No notes found',
    'list.export': 'Export',
    'list.exportDemo': 'Export is not available in demo mode',
    'demo.banner': 'Demo mode: data resets when the server restarts.',
    'edit.heading': 'Edit note',
    'edit.save': 'Save',
    'edit.saved': 'Saved',
    'edit.back': 'Back to notes',
    'lang.switch': 'Norsk',
  },
  nb: {
    'app.title': 'Jotter',
    'list.count': '{n} notater',
    'list.new': 'Nytt notat',
    'list.titleField': 'Tittel',
    'list.bodyField': 'Tekst',
    'list.create': 'Opprett',
    'list.ok': 'OK',
    'list.pin': 'Fest (kommer snart)',
    'list.search': 'Søk',
    'list.searchFailed': 'Søket feilet',
    'list.noResults': 'Ingen notater funnet',
    'list.export': 'Eksporter',
    'list.exportDemo': 'Eksport er ikke tilgjengelig i demomodus',
    'demo.banner': 'Demomodus: data tilbakestilles når serveren starter på nytt.',
    'edit.heading': 'Rediger notat',
    'edit.save': 'Lagre',
    'edit.saved': 'Lagret',
    'edit.back': 'Tilbake til notatene',
    'lang.switch': 'English',
  },
};

export const lang = new URLSearchParams(location.search).get('lang') ?? localStorage.getItem('lang') ?? 'en';
localStorage.setItem('lang', lang);

export function t(key, vars = {}) {
  const text = strings[lang]?.[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => vars[name]);
}

export function otherLang() {
  return lang === 'nb' ? 'en' : 'nb';
}
