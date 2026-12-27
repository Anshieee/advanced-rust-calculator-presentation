/* ==========================================================================
 * Calculator UI: builds the device DOM, renders the LCD from the machine's
 * view model, wires pointer + keyboard input, mode tabs and one-click examples.
 * ========================================================================== */
import { KEYPAD, keysForEvent } from './keys.js';
import { Calculator } from './machine.js';
import { EXAMPLES, MODE_ORDER, MODE_LABEL } from './examples.js';
import { t, tHtml, onLangChange } from '../i18n.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const frac = (n, d) => `<span class="frac"><span>${esc(n)}</span><span>${esc(d)}</span></span>`;

/** Turns engine text into LCD markup: stacked fractions and superscript exponents. */
export function fmtResult(text) {
  let m = /^(−?)(\d+) (\d+)⁄(\d+)$/.exec(text);
  if (m) return `${m[1]}<span class="mixed">${m[2]}${frac(m[3], m[4])}</span>`;
  m = /^(−?)([^⁄]+)⁄([^⁄]+)$/.exec(text);
  if (m) return `${m[1]}${frac(m[2], m[3])}`;
  return esc(text).replace(/×10\^(−?\d+)/g, '×10<sup>$1</sup>');
}
const visibleLen = (text) => text.replace(/×10\^/g, 'E').replace(/⁄/g, '/').length;

const IND = [
  ['shift', 'S'], ['alpha', 'A'], ['hyp', 'hyp'], ['D', 'D'], ['R', 'R'], ['CMPLX', 'CMPLX'],
  ['STAT', 'STAT'], ['EQN', 'EQN'], ['MAT', 'MAT'], ['TABLE', 'TABLE'], ['M', 'M'],
];
const OPT = [['FIX', 'FIX'], ['SCI', 'SCI'], ['INS', 'INS']];

function keyAria(k) {
  const name = /^d\d$/.test(k.id) ? k.label : t(`key.${k.id}`);
  const extra = [k.shift && `SHIFT: ${k.shift}`, k.alpha && k.id !== 'alpha' && `ALPHA: ${k.alpha}`].filter(Boolean).join(' — ');
  return extra ? `${name} — ${extra}` : name;
}

function keyHTML(k) {
  const lg = `${k.shift ? `<span class="lg-shift">${esc(k.shift)}</span>` : ''}${k.alpha ? `<span class="lg-alpha">${esc(k.alpha)}</span>` : ''}`;
  const pressed = k.id === 'shift' || k.id === 'alpha' || k.id === 'hyp' ? ' aria-pressed="false"' : '';
  return `<div class="keycell" data-id="${k.id}"><div class="legend" aria-hidden="true">${lg}</div><button type="button" class="key key-${k.kind}" data-key="${k.id}" aria-label="${esc(keyAria(k))}"${pressed}>${esc(k.label)}</button></div>`;
}

function deviceHTML() {
  const ind = IND.map(([id, label]) => `<span data-ind="${id}">${label}</span>`).join('');
  const opt = OPT.map(([id, label]) => `<span class="opt" data-ind="${id}">${label}</span>`).join('');
  return `
  <div class="device" tabindex="0" role="group" dir="ltr" data-i18n-attr="aria-label:dev.aria">
    <div class="dev-top">
      <div class="dev-name">SC-991<small>RUSTCALC</small></div>
      <div class="solar" aria-hidden="true"></div>
    </div>
    <div class="lcd" aria-hidden="true">
      <div class="lcd-status">${ind}<span class="sp"></span>${opt}<span class="ud"><span data-ind="up">▲</span><span data-ind="down">▼</span></span></div>
      <div class="lcd-body" data-body></div>
    </div>
    <div class="keys keys--top" role="group" data-i18n-attr="aria-label:dev.keys">${KEYPAD.top.flat().map(keyHTML).join('')}</div>
    <div class="keys keys--main">${KEYPAD.main.flat().map(keyHTML).join('')}</div>
  </div>`;
}

/* ------------------------------ LCD renderers ------------------------------ */
function renderCalc(v) {
  const { line1: l1, line2: l2 } = v;
  const caret = l1.cursor ? `<span class="caret${l1.overwrite ? ' ovr' : ''}"></span>` : '';
  const len = visibleLen(l2.text);
  const size = l2.kind === 'error' ? '' : len > 24 ? ' xlong' : len > 13 ? ' long' : '';
  return `<div class="l1"><div class="l1-inner">${esc(l1.before)}${caret}${esc(l1.after)}</div></div><div class="l2 ${l2.kind}${size}">${l2.kind === 'result' ? fmtResult(l2.text) : esc(l2.text)}</div>`;
}

function renderMenu(v) {
  const items = v.items
    .map((it) => `<div class="m-item${it.on ? ' on' : ''}"><b>${it.n}</b>${esc(it.label)}</div>`)
    .join('');
  return `<div class="m-title"><span>${esc(v.title)}</span></div><div class="m-grid" style="--cols:${v.cols}">${items}</div>`;
}

function renderGrid(v) {
  const caret = '<span class="caret"></span>';
  const edit = v.edit
    ? `<div class="g-edit"><span class="lbl">${esc(v.edit.label)}=</span>${
        v.edit.fresh ? `<span class="sel">${esc(v.edit.before + v.edit.after) || ' '}</span>` : `<span>${esc(v.edit.before)}${caret}${esc(v.edit.after)}</span>`
      }</div>`
    : '';
  const list = !!v.list;
  const rowCls = list ? 'nohead list' + (v.ncols === 2 ? ' two' : '') : '';
  const head = v.head
    ? `<div class="g-row g-head${list ? ' nohead' : ''}">${list ? '' : '<span class="g-h"></span>'}${v.head.map((h) => `<span class="g-c">${esc(h)}</span>`).join('')}</div>`
    : '';
  const rows = v.rows
    .map(
      (r) =>
        `<div class="g-row ${rowCls}">${list ? '' : `<span class="g-h">${esc(r.h || '')}</span>`}${r.cells
          .map((c) => `<span class="g-c${c.on ? ' on' : ''}">${list ? fmtResult(c.t) : esc(c.t)}</span>`)
          .join('')}</div>`,
    )
    .join('');
  return `<div class="g" style="--nc:${v.ncols}"><div class="g-top"><span>${esc(v.title)}</span><span class="g-msg">${esc(v.msg || '')}</span></div>${edit}${head}${rows}</div>`;
}

/* ------------------------------ device mount ------------------------------ */
export function mountCalculator(host, statusEl, liveEl) {
  const calc = new Calculator({ t });
  host.innerHTML = deviceHTML();
  const device = host.querySelector('.device');
  const body = host.querySelector('[data-body]');
  const indEls = [...host.querySelectorAll('[data-ind]')];
  const toggles = ['shift', 'alpha', 'hyp'].map((id) => [id, host.querySelector(`[data-key="${id}"]`)]);
  let lastSpoken = '';

  function updateStatus() {
    if (!statusEl) return;
    const off = !calc.on;
    const active = device.contains(document.activeElement);
    statusEl.textContent = t(off ? 'dev.off' : active ? 'dev.active' : 'dev.hint');
  }

  function render() {
    const v = calc.getView();
    indEls.forEach((el) => el.classList.toggle('on', !!v.ind[el.dataset.ind]));
    device.classList.toggle('is-shift', v.ind.shift);
    device.classList.toggle('is-alpha', v.ind.alpha);
    device.classList.toggle('is-hyp', v.ind.hyp);
    toggles.forEach(([id, el]) => el.setAttribute('aria-pressed', String(!!v.ind[id])));

    if (v.kind === 'calc') body.innerHTML = renderCalc(v);
    else if (v.kind === 'menu') body.innerHTML = renderMenu(v);
    else if (v.kind === 'grid') body.innerHTML = renderGrid(v);
    else body.innerHTML = '<div class="lcd-off">OFF</div>';

    const line = body.querySelector('.l1');
    if (line) {
      const caret = line.querySelector('.caret');
      if (caret) {
        const right = caret.offsetLeft + 12;
        if (right > line.clientWidth + line.scrollLeft) line.scrollLeft = right - line.clientWidth;
        else if (caret.offsetLeft < line.scrollLeft) line.scrollLeft = Math.max(0, caret.offsetLeft - 12);
      } else line.scrollLeft = 0;
    }

    if (liveEl) {
      const spoken = calc.speak();
      if (spoken !== lastSpoken) {
        lastSpoken = spoken;
        liveEl.textContent = spoken;
      }
    }
    updateStatus();
  }

  calc.subscribe(render);

  /* pointer input: keep focus on the device so the keyboard keeps working */
  host.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button.key');
    if (!b) return;
    e.preventDefault();
    device.focus({ preventScroll: true });
    b.classList.add('pressed');
  });
  const release = () => host.querySelectorAll('.key.pressed').forEach((b) => b.classList.remove('pressed'));
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => host.addEventListener(n, release));
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button.key');
    if (b) calc.press(b.dataset.key);
  });

  /* physical keyboard (only while the device has focus) */
  device.addEventListener('keydown', (e) => {
    const onKey = e.target.closest && e.target.closest('button.key');
    if (onKey && (e.key === 'Enter' || e.key === ' ')) return; // native button activation
    const seq = keysForEvent(e);
    if (!seq) return;
    e.preventDefault();
    seq.forEach((id) => calc.press(id));
    const last = host.querySelector(`[data-key="${seq[seq.length - 1]}"]`);
    if (last) {
      last.classList.add('pressed');
      setTimeout(() => last.classList.remove('pressed'), 110);
    }
  });
  device.addEventListener('focusin', updateStatus);
  device.addEventListener('focusout', () => setTimeout(updateStatus, 0));

  function refreshLabels() {
    [...KEYPAD.top.flat(), ...KEYPAD.main.flat()].forEach((k) => {
      const el = host.querySelector(`[data-key="${k.id}"]`);
      if (el) el.setAttribute('aria-label', keyAria(k));
    });
  }

  render();
  return { calc, device, render, refreshLabels, updateStatus };
}

/* -------------------------- try section: tabs + examples -------------------------- */
const ERR_EXAMPLES = new Set(['comp5', 'comp6', 'mat4']);

export function mountTry() {
  const host = document.getElementById('device-mount');
  if (!host) return null;
  const tabsEl = document.getElementById('mode-tabs');
  const exEl = document.getElementById('ex-list');
  const panel = document.getElementById('try-panel');
  const { calc, device, refreshLabels, updateStatus } = mountCalculator(host, document.getElementById('dev-status'), document.getElementById('calc-live'));
  let shown = null;

  function renderTabs() {
    tabsEl.innerHTML = MODE_ORDER.map(
      (m) =>
        `<button type="button" role="tab" class="mode-tab" id="mode-tab-${m}" data-mode="${m}" aria-controls="try-panel" aria-selected="${calc.mode === m}" tabindex="${calc.mode === m ? 0 : -1}"><b>${MODE_LABEL[m]}</b><small>${tHtml(`mode.${m}`)}</small></button>`,
    ).join('');
  }

  function renderExamples() {
    exEl.innerHTML = EXAMPLES[calc.mode]
      .map(
        (ex) =>
          `<button type="button" class="ex${ERR_EXAMPLES.has(ex.id) ? ' ex--err' : ''}" data-ex="${ex.id}"><span>${tHtml(`ex.${ex.id}`)}</span><code dir="ltr">${esc(ex.preview)}</code></button>`,
      )
      .join('');
    panel.setAttribute('aria-labelledby', `mode-tab-${calc.mode}`);
  }

  function sync() {
    if (shown === calc.mode) return;
    shown = calc.mode;
    renderTabs();
    renderExamples();
  }

  tabsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    calc.powerOn();
    calc.setMode(b.dataset.mode);
    calc.emit();
    device.focus({ preventScroll: true });
  });
  tabsEl.addEventListener('keydown', (e) => {
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1;
    const i = MODE_ORDER.indexOf(calc.mode);
    let n = null;
    if (e.key === 'ArrowRight') n = i + dir;
    if (e.key === 'ArrowLeft') n = i - dir;
    if (n === null) return;
    e.preventDefault();
    const m = MODE_ORDER[(n + MODE_ORDER.length) % MODE_ORDER.length];
    calc.powerOn();
    calc.setMode(m);
    calc.emit();
    tabsEl.querySelector(`[data-mode="${m}"]`)?.focus();
  });

  exEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ex]');
    if (!b) return;
    const ex = EXAMPLES[calc.mode].find((x) => x.id === b.dataset.ex);
    if (!ex) return;
    ex.run(calc);
    const r = device.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight) {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      device.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    }
  });

  calc.subscribe(sync);
  sync();

  onLangChange(() => {
    shown = null;
    sync();
    refreshLabels();
    updateStatus();
  });
  return calc;
}
