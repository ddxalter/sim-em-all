import {translate} from '../i18n.js';
// SIM 'EM ALL — Technical Report Interactive Helpers · 2026-12-15 · Gemini 4 Neon (High)
/* 2026-12-15 JST · Codex (GPT-6) */
'use strict';
(() => {
  const root = document.documentElement;
  const lang = root.lang === 'ja' ? 'ja' : 'en';

  // 1. Theme toggle (persisted in localStorage, defaults to dark to match 3D showcase)
  function applyTheme(theme) {
    if (theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      const isLight = theme === 'light';
      btn.setAttribute('aria-pressed', String(isLight));
      btn.textContent=translate(lang,isLight?'themeLight':'themeDark');
    }
  }
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('sim-em-all-theme'); } catch {}
  applyTheme(savedTheme === 'light' ? 'light' : 'dark');
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      try { localStorage.setItem('sim-em-all-theme', next); } catch {}
    });
  }

  // 2. Preserve current #section anchor when switching languages
  function syncLangHash() {
    const hash = location.hash || '';
    document.querySelectorAll('[data-lang-link]').forEach(a => {
      const base = a.getAttribute('data-lang-link');
      a.setAttribute('href', base + hash);
    });
  }
  syncLangHash();
  window.addEventListener('hashchange', syncLangHash);

})();
