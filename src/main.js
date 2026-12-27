/* ==========================================================================
 * RustCalc site — entry point. Plain JavaScript, no framework.
 * Order: fonts + CSS → language → theme → navigation → calculator → extras
 * ========================================================================== */
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';

import './styles/theme.css';
import './styles/main.css';
import './styles/calc.css';

import { SITE } from './config.js';
import { applyTranslations, detectLang, getLang, onLangChange, setLang } from './i18n.js';
import { mountTry } from './calc/ui.js';
import { mountCodeTour } from './code-tour.js';

const $ = (sel, root = document) => root.querySelector(sel);
const root = document.documentElement;

/* ------------------------------ config → DOM ------------------------------ */
function applyConfig() {
  document.querySelectorAll('[data-link]').forEach((el) => {
    const href = SITE.links[el.dataset.link];
    if (href) el.setAttribute('href', href);
  });
  document.querySelectorAll('[data-url]').forEach((el) => {
    el.textContent = (SITE.links[el.dataset.url] || '').replace(/^https?:\/\//, '').replace(/^mailto:/, '');
  });
  document.querySelectorAll('[data-text]').forEach((el) => {
    const key = el.dataset.text;
    const val = key === 'year' ? SITE.year : SITE.text[key];
    if (val !== undefined) el.textContent = val;
  });
}

/* --------------------------------- theme --------------------------------- */
const THEME_KEY = 'rustcalc.theme';
function setTheme(theme, persist = true) {
  const dark = theme === 'dark';
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  $('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1f1e1a' : '#f4efe0');
  const btn = $('#theme-toggle');
  btn.setAttribute('aria-pressed', String(dark));
  const label = $('#theme-label');
  label.dataset.i18n = dark ? 'ctl.toLight' : 'ctl.toDark';
  applyTranslations(btn);
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch (_) {
      /* storage unavailable */
    }
  }
}

/* -------------------------------- language -------------------------------- */
function syncLangButton() {
  const lang = getLang();
  document.querySelectorAll('#lang-toggle [data-l]').forEach((s) => {
    if (s.dataset.l === lang) s.setAttribute('aria-current', 'true');
    else s.removeAttribute('aria-current');
  });
}

/* ---------------------------- navigation (mobile) ---------------------------- */
function initNav() {
  const nav = $('#site-nav');
  const btn = $('#menu-toggle');
  const label = $('#menu-label');
  const set = (open) => {
    nav.dataset.open = String(open);
    btn.setAttribute('aria-expanded', String(open));
    label.dataset.i18n = open ? 'ctl.menuClose' : 'ctl.menuOpen';
    applyTranslations(btn);
  };
  btn.addEventListener('click', () => set(nav.dataset.open !== 'true'));
  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) set(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.dataset.open === 'true') {
      set(false);
      btn.focus();
    }
  });
  window.matchMedia('(min-width: 1200px)').addEventListener('change', (e) => e.matches && set(false));

  // Highlight the section that is currently in view
  const links = [...nav.querySelectorAll('.nav-links a')];
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.removeAttribute('aria-current'));
        byId.get(en.target.id)?.setAttribute('aria-current', 'true');
      });
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  byId.forEach((_, id) => {
    const sec = document.getElementById(id);
    if (sec) io.observe(sec);
  });
}

/* --------------------------------- extras --------------------------------- */
function initReveal() {
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      }),
    { threshold: 0.08, rootMargin: '0px 0px -40px 0px' },
  );
  els.forEach((el) => io.observe(el));
}

function initCopy() {
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.parentElement.querySelector('code').cloneNode(true);
      code.querySelectorAll('.prompt').forEach((p) => p.remove());
      const text = code.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      btn.classList.add('done');
      btn.dataset.i18n = 'ctl.copied';
      applyTranslations(btn);
      setTimeout(() => {
        btn.classList.remove('done');
        btn.dataset.i18n = 'ctl.copy';
        applyTranslations(btn);
      }, 1600);
    });
  });
}

/* ---------------------------------- boot ---------------------------------- */
function boot() {
  const savedTheme = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  setLang(detectLang(), { persist: false });
  setTheme(savedTheme, false);
  applyConfig();
  syncLangButton();
  onLangChange(syncLangButton);

  $('#theme-toggle').addEventListener('click', () => setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
  $('#lang-toggle').addEventListener('click', () => setLang(getLang() === 'ar' ? 'en' : 'ar'));

  initNav();
  mountTry();
  mountCodeTour($('#code-tour'));
  initCopy();
  initReveal();
  // Code-tour re-applies translations itself; re-apply config text after any language switch.
  onLangChange(applyConfig);
}

boot();
