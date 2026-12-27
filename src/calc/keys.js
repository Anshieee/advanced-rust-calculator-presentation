/* ==========================================================================
 * Keypad definition (data only).
 *   id     – stable identifier used by the state machine and i18n (aria-label)
 *   label  – main legend      shift – SHIFT legend (yellow)   alpha – ALPHA legend (red)
 *   t/s/a  – token inserted for the main / SHIFT / ALPHA layer
 *   h/hs   – token inserted after `hyp` (and `hyp` + SHIFT)
 * ========================================================================== */
import { X_BAR } from './engine.js';

const k = (id, label, o = {}) => ({ id, label, kind: 'fn', ...o });
const digit = (d, o = {}) => k(`d${d}`, String(d), { kind: 'num', t: String(d), ...o });

export const KEYPAD = {
  top: [
    [
      k('shift', 'SHIFT', { kind: 'shift' }),
      k('alpha', 'ALPHA', { kind: 'alpha' }),
      k('left', '◀', { kind: 'nav' }),
      k('up', '▲', { kind: 'nav' }),
      k('down', '▼', { kind: 'nav' }),
      k('right', '▶', { kind: 'nav' }),
    ],
    [
      k('mode', 'MODE', { shift: 'SETUP' }),
      k('sd', 'S<=>D', { shift: '⇄ a b/c' }),
      k('rcl', 'RCL', { shift: 'STO' }),
      k('mplus', 'M+', { shift: 'M−', alpha: 'M', a: 'M' }),
      k('abs', 'Abs', { t: 'Abs(' }),
      k('pct', '%', { t: '%' }),
    ],
    [
      k('inv', 'x⁻¹', { shift: 'x!', t: '⁻¹', s: '!' }),
      k('sq', 'x²', { shift: 'x³', t: '²', s: '³' }),
      k('pow', 'xʸ', { shift: 'ʸ√x', t: '^', s: 'ˣ√' }),
      k('sqrt', '√', { shift: '∛', t: '√(', s: '∛(' }),
      k('log', 'log', { shift: '10ˣ', t: 'log(', s: '10^(' }),
      k('ln', 'ln', { shift: 'eˣ', alpha: 'B', t: 'ln(', s: 'e^(', a: 'B' }),
    ],
    [
      k('neg', '(−)', { alpha: 'A', t: '−', a: 'A' }),
      k('frac', 'a b/c', { t: '⁄' }),
      k('hyp', 'hyp', { alpha: 'C', a: 'C' }),
      k('sin', 'sin', { shift: 'sin⁻¹', alpha: 'D', t: 'sin(', s: 'sin⁻¹(', a: 'D', h: 'sinh(', hs: 'sinh⁻¹(' }),
      k('cos', 'cos', { shift: 'cos⁻¹', alpha: 'E', t: 'cos(', s: 'cos⁻¹(', a: 'E', h: 'cosh(', hs: 'cosh⁻¹(' }),
      k('tan', 'tan', { shift: 'tan⁻¹', alpha: 'F', t: 'tan(', s: 'tan⁻¹(', a: 'F', h: 'tanh(', hs: 'tanh⁻¹(' }),
    ],
    [
      k('lp', '(', { alpha: 'X', t: '(', a: 'X' }),
      k('rp', ')', { alpha: 'Y', t: ')', a: 'Y' }),
      k('ncr', 'nCr', { shift: 'nPr', t: 'nCr', s: 'nPr' }),
      k('imag', 'i', { shift: '∠', t: 'i', s: '∠' }),
      k('pi', 'π', { shift: 'e', t: 'π', s: 'e' }),
      k('ran', 'Ran#', { t: 'Ran#' }),
    ],
  ],
  main: [
    [digit(7), digit(8), digit(9), k('del', 'DEL', { kind: 'del', shift: 'INS' }), k('ac', 'AC', { kind: 'ac', shift: 'OFF' })],
    [digit(4, { shift: 'MAT' }), digit(5), digit(6), k('times', '×', { kind: 'op', t: '×' }), k('divide', '÷', { kind: 'op', t: '÷' })],
    [digit(1, { shift: 'STAT' }), digit(2, { shift: 'CMPLX' }), digit(3), k('plus', '+', { kind: 'op', t: '+' }), k('minus', '−', { kind: 'op', t: '−' })],
    [digit(0), k('dot', '.', { kind: 'num', t: '.' }), k('exp', '×10ˣ', { t: '×10^' }), k('ans', 'Ans', { t: 'Ans' }), k('eq', '=', { kind: 'eq' })],
  ],
};

export const KEY_BY_ID = {};
[...KEYPAD.top, ...KEYPAD.main].forEach((row) => row.forEach((key) => (KEY_BY_ID[key.id] = key)));

/** Physical keyboard → key sequence. Returns an array of key ids or null. */
export function keysForEvent(e) {
  const { key } = e;
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (/^[0-9]$/.test(key)) return [`d${key}`];
  const map = {
    '.': ['dot'], ',': ['dot'], '+': ['plus'], '-': ['minus'], '*': ['times'], '/': ['divide'],
    '^': ['pow'], '(': ['lp'], ')': ['rp'], '%': ['pct'], '!': ['shift', 'inv'], '=': ['eq'],
    Enter: ['eq'], Backspace: ['del'], Delete: ['del'], Escape: ['ac'],
    ArrowLeft: ['left'], ArrowRight: ['right'], ArrowUp: ['up'], ArrowDown: ['down'],
    x: ['times'], p: ['pi'], e: ['shift', 'pi'], r: ['sqrt'], s: ['sin'], c: ['cos'], t: ['tan'],
    l: ['ln'], g: ['log'], i: ['imag'], a: ['ans'], q: ['sq'], m: ['mode'], h: ['hyp'],
    // Upper-case letters are the ALPHA variables
    A: ['alpha', 'neg'], B: ['alpha', 'ln'], C: ['alpha', 'hyp'], D: ['alpha', 'sin'], E: ['alpha', 'cos'],
    F: ['alpha', 'tan'], X: ['alpha', 'lp'], Y: ['alpha', 'rp'], M: ['alpha', 'mplus'],
    '≠': null,
  };
  return map[key] || null;
}

export { X_BAR };
