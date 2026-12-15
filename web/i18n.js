// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
import ja from './locales/ja.js';
import en from './locales/en.js';

export const messages = {ja,en};
export function resolveLanguage(requested, browser) {
  for (const tag of [requested,browser]) {
    const code=tag?.toLowerCase().split('-')[0];
    if (Object.hasOwn(messages,code)) return code;
  }
  return 'en';
}

export function translate(language,key,values={}) {
  const text=messages[language]?.[key] ?? en[key];
  if (typeof text!=='string') throw new Error('Missing translation: '+key);
  return text.replace(/\{(\w+)\}/g,(_,name)=>{
    if (!Object.hasOwn(values,name)) throw new Error('Missing '+name+' for '+key);
    return String(values[name]);
  });
}

export const language=resolveLanguage(new URLSearchParams(globalThis.location?.search).get('lang'),globalThis.navigator?.language);
export const t=(key,values)=>translate(language,key,values);

export function localizePage(doc) {
  doc.documentElement.lang=language;
  for(const element of doc.querySelectorAll('[data-i18n]')) {
    element.textContent=t(element.dataset.i18n);
  }
  for(const attr of ['aria-label','title','content']) {
    const marker='data-i18n-'+attr;
    for(const element of doc.querySelectorAll('['+marker+']')) {
      element.setAttribute(attr,t(element.getAttribute(marker)));
    }
  }
}
