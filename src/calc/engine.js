/* ==========================================================================
 * RustCalc / SC-991 — calculation engine (pure JavaScript, no DOM access)
 * --------------------------------------------------------------------------
 *  This file re-implements, in JS, the logic of the Rust engine so that the
 *  in-page calculator works with no server.
 *
 *  ★ WEBASSEMBLY HOOK (plug the real Rust engine in later) ★
 *  ---------------------------------------------------------
 *  Everything the UI needs from the maths layer goes through the `engine`
 *  object exported at the bottom of this file:
 *
 *      engine.evaluate(expression: string, ctx) -> number | {re,im} | {rows,cols,data}
 *      engine.solveEquation(kind, coefficients[])  -> [{ label, value }]
 *      engine.buildTable(expr, start, end, step, ctx) -> [{ x, y }]
 *      engine.statSummary(type, xs, ys)           -> { n, 'Σx', ... }
 *
 *  To drive the UI from Rust compiled to WASM (wasm-pack build --target web):
 *
 *      import init, { eval_json } from './pkg/rustcalc.js';
 *      await init();
 *      registerBackend({
 *        evaluate: (expr, ctx) => JSON.parse(eval_json(expr, JSON.stringify(ctx))),
 *      });
 *
 *  Errors thrown by a backend must be `CalcError` instances whose `kind` is
 *  one of: 'Syntax ERROR' | 'Math ERROR' | 'Dim ERROR'.
 *
 *  Value shapes (plain JSON, so they cross the WASM boundary easily):
 *      real     -> number
 *      complex  -> { re: number, im: number }
 *      matrix   -> { rows: number, cols: number, data: number[][] }
 * ========================================================================== */

export const E_SYNTAX = 'Syntax ERROR';
export const E_MATH = 'Math ERROR';
export const E_DIM = 'Dim ERROR';

export class CalcError extends Error {
  constructor(kind) {
    super(kind);
    this.name = 'CalcError';
    this.kind = kind;
  }
}
const fail = (kind) => {
  throw new CalcError(kind);
};

/* ----------------------------- value helpers ----------------------------- */
export const cx = (re, im = 0) => ({ re, im });
export const isCx = (v) => v !== null && typeof v === 'object' && 're' in v;
export const isMat = (v) => v !== null && typeof v === 'object' && Array.isArray(v.data);
export const mat = (data) => ({ rows: data.length, cols: data[0].length, data });
const toCx = (v) => (isCx(v) ? v : cx(v, 0));

/** Round to 15 significant digits (what a hardware calculator keeps internally). */
export const clean = (x) => (x === 0 || !Number.isFinite(x) ? x : parseFloat(x.toPrecision(15)));
const chk = (x) => {
  if (typeof x === 'number' && !Number.isFinite(x)) fail(E_MATH);
  return x;
};
const tiny = (x) => (Math.abs(x) < 1e-15 ? 0 : clean(x));
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));

/** Collapse a complex number that is (numerically) real. */
const tidy = (z) => {
  const eps = 1e-14 * Math.max(Math.abs(z.re), Math.abs(z.im));
  return cx(Math.abs(z.re) < eps ? 0 : clean(z.re), Math.abs(z.im) < eps ? 0 : clean(z.im));
};
const realOnly = (v) => {
  if (isMat(v)) fail(E_MATH);
  if (isCx(v)) {
    if (Math.abs(v.im) < 1e-14 * Math.max(1, Math.abs(v.re))) return v.re;
    fail(E_MATH);
  }
  return v;
};

/* --------------------------------- lexer --------------------------------- */
const FN_TOKENS = [
  'sinh⁻¹(', 'cosh⁻¹(', 'tanh⁻¹(', 'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(',
  'sinh(', 'cosh(', 'tanh(', 'sin(', 'cos(', 'tan(',
  'log(', 'ln(', '√(', '∛(', 'Abs(', 'Arg(', 'Conj(', 'ReP(', 'ImP(',
  'Det(', 'Trn(', 'Inv(', 'ŷ(',
].sort((a, b) => b.length - a.length);

export const VAR_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M'];
export const X_BAR = 'x\u0304';
export const STAT_NAMES = [
  'n', 'Σx', 'Σx²', X_BAR, 'σx', 'sx', 'minX', 'maxX',
  'Σy', 'Σy²', 'Σxy', 'ȳ', 'σy', 'sy', 'RegA', 'RegB', 'r',
];
const NAME_TOKENS = [
  'Ans', 'Ran#', 'MatAns', 'MatA', 'MatB', 'MatC', 'nCr', 'nPr',
  'π', 'e', 'i', ...STAT_NAMES, ...VAR_NAMES,
].sort((a, b) => b.length - a.length);
const OP_TOKENS = ['ˣ√', '⁻¹', '+', '−', '-', '×', '*', '÷', '/', '^', '(', ')', '!', '%', '²', '³', '⁄', '∠', '→'];
const OP_ALIAS = { '-': '−', '*': '×', '/': '÷' };
const NUM_RE = /^(\d+\.?\d*|\.\d+)/;

export function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ') {
      i++;
      continue;
    }
    const rest = src.slice(i);
    const num = NUM_RE.exec(rest);
    if (num) {
      if (src[i + num[0].length] === '.') fail(E_SYNTAX); // "1.2.3"
      out.push({ t: 'num', v: parseFloat(num[0]), raw: num[0] });
      i += num[0].length;
      continue;
    }
    const fn = FN_TOKENS.find((s) => rest.startsWith(s));
    if (fn) {
      out.push({ t: 'fn', v: fn.slice(0, -1), raw: fn });
      i += fn.length;
      continue;
    }
    if (ch === '√' || ch === '∛') {
      if (rest.startsWith('√(') || rest.startsWith('∛(')) fail(E_SYNTAX);
      out.push({ t: 'fn', v: ch, raw: ch, bare: true });
      i++;
      continue;
    }
    const op = OP_TOKENS.find((s) => rest.startsWith(s));
    if (op) {
      const v = OP_ALIAS[op] || op;
      out.push({ t: 'op', v, raw: v });
      i += op.length;
      continue;
    }
    const nm = NAME_TOKENS.find((s) => rest.startsWith(s));
    if (nm) {
      if (nm === 'nCr' || nm === 'nPr') out.push({ t: 'op', v: nm, raw: nm });
      else out.push({ t: 'id', v: nm, raw: nm });
      i += nm.length;
      continue;
    }
    fail(E_SYNTAX);
  }
  return out;
}

/** Split an expression string into the same tokens the line editor uses. */
export const splitTokens = (src) => lex(src).map((t) => t.raw);

/* --------------------------------- parser -------------------------------- */
const POSTFIX = ['²', '³', '⁻¹', '!', '%'];

export function parse(src) {
  const toks = lex(src);
  let p = 0;
  const isOp = (v) => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
  const bin = (op, a, b) => ({ k: 'bin', op, a, b });

  function closeParen() {
    if (isOp(')')) p++;
    else if (p < toks.length) fail(E_SYNTAX); // otherwise auto-close at end of input
  }
  const startsPrimary = () => {
    if (p >= toks.length) return false;
    const t = toks[p];
    return t.t === 'num' || t.t === 'id' || t.t === 'fn' || (t.t === 'op' && t.v === '(');
  };

  function primary() {
    const t = toks[p++];
    if (!t) fail(E_SYNTAX);
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'id') return { k: 'id', n: t.v };
    if (t.t === 'fn') {
      if (t.bare) return { k: 'fn', n: t.v, a: primary() };
      const a = addsub();
      closeParen();
      return { k: 'fn', n: t.v, a };
    }
    if (t.t === 'op' && t.v === '(') {
      const a = addsub();
      closeParen();
      return { k: 'grp', a };
    }
    return fail(E_SYNTAX);
  }
  function postfix() {
    let n = primary();
    while (p < toks.length && toks[p].t === 'op' && POSTFIX.includes(toks[p].v)) {
      n = { k: 'post', op: toks[p++].v, a: n };
    }
    return n;
  }
  function powerOperand() {
    if (isOp('−')) {
      p++;
      return { k: 'neg', a: powerOperand() };
    }
    if (isOp('+')) {
      p++;
      return powerOperand();
    }
    return power();
  }
  function power() {
    const base = postfix();
    if (isOp('^') || isOp('ˣ√')) {
      const op = toks[p++].v;
      return bin(op, base, powerOperand());
    }
    return base;
  }
  function fracbar() {
    let n = power();
    while (isOp('⁄')) {
      p++;
      n = bin('⁄', n, power());
    }
    return n;
  }
  function unary() {
    if (isOp('−')) {
      p++;
      return { k: 'neg', a: unary() };
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return fracbar();
  }
  function polar() {
    let n = unary();
    if (isOp('∠')) {
      p++;
      n = bin('∠', n, unary());
    }
    return n;
  }
  function implicit() {
    let n = polar();
    while (startsPrimary()) n = bin('×', n, polar());
    return n;
  }
  function comb() {
    let n = implicit();
    while (isOp('nCr') || isOp('nPr')) {
      const op = toks[p++].v;
      n = bin(op, n, implicit());
    }
    return n;
  }
  function muldiv() {
    let n = comb();
    while (isOp('×') || isOp('÷')) {
      const op = toks[p++].v;
      n = bin(op, n, comb());
    }
    return n;
  }
  function addsub() {
    let n = muldiv();
    while (isOp('+') || isOp('−')) {
      const op = toks[p++].v;
      n = bin(op, n, muldiv());
    }
    return n;
  }
  function statement() {
    const n = addsub();
    if (isOp('→')) {
      p++;
      const t = toks[p++];
      if (!t || t.t !== 'id' || !VAR_NAMES.includes(t.v)) fail(E_SYNTAX);
      return { k: 'store', a: n, n: t.v };
    }
    return n;
  }

  if (!toks.length) fail(E_SYNTAX);
  const tree = statement();
  if (p < toks.length) fail(E_SYNTAX);
  return tree;
}

/* ------------------------------- arithmetic ------------------------------ */
const rAdd = (a, b) => {
  let r = a + b;
  if (Math.abs(r) < Math.max(Math.abs(a), Math.abs(b)) * 1e-15) r = 0;
  return clean(r);
};

function rPow(a, b, ctx) {
  if (a === 0 && b === 0) fail(E_MATH);
  if (a === 0 && b < 0) fail(E_MATH);
  if (a < 0 && !Number.isInteger(b)) {
    const f = toFraction(b, 99);
    if (f && f.q % 2 === 1) {
      const r = Math.pow(-a, b);
      return chk(clean(f.p % 2 === 0 ? r : -r));
    }
    if (ctx.complex) return cxPow(cx(a, 0), cx(b, 0));
    fail(E_MATH);
  }
  return chk(clean(Math.pow(a, b)));
}

function cxMul(a, b) {
  return cx(clean(a.re * b.re - a.im * b.im), clean(a.re * b.im + a.im * b.re));
}
function cxDiv(a, b) {
  const d = b.re * b.re + b.im * b.im;
  if (d === 0) fail(E_MATH);
  return cx(clean((a.re * b.re + a.im * b.im) / d), clean((a.im * b.re - a.re * b.im) / d));
}
function cxPow(a, b) {
  if (a.re === 0 && a.im === 0) {
    if (b.re <= 0) fail(E_MATH);
    return cx(0, 0);
  }
  if (b.im === 0 && Number.isInteger(b.re) && Math.abs(b.re) <= 100) {
    let r = cx(1, 0);
    let base = a;
    let n = Math.abs(b.re);
    while (n) {
      if (n & 1) r = cxMul(r, base);
      base = cxMul(base, base);
      n = Math.floor(n / 2);
    }
    return b.re < 0 ? cxDiv(cx(1, 0), r) : r;
  }
  const logr = Math.log(Math.hypot(a.re, a.im));
  const th = Math.atan2(a.im, a.re);
  const x = b.re * logr - b.im * th;
  const y = b.im * logr + b.re * th;
  const m = Math.exp(x);
  return tidy(cx(m * Math.cos(y), m * Math.sin(y)));
}

function cxArith(op, a, b) {
  switch (op) {
    case '+': return cx(rAdd(a.re, b.re), rAdd(a.im, b.im));
    case '−': return cx(rAdd(a.re, -b.re), rAdd(a.im, -b.im));
    case '×': return cxMul(a, b);
    case '÷': return cxDiv(a, b);
    default: return cxPow(a, b);
  }
}

function realArith(op, a, b, ctx) {
  switch (op) {
    case '+': return rAdd(a, b);
    case '−': return rAdd(a, -b);
    case '×': return chk(clean(a * b));
    case '÷':
      if (b === 0) fail(E_MATH);
      return chk(clean(a / b));
    default: return rPow(a, b, ctx);
  }
}

/* -------------------------------- matrices -------------------------------- */
const mapMat = (m, f) => mat(m.data.map((row) => row.map(f)));

export function matMul(a, b) {
  if (a.cols !== b.rows) fail(E_DIM);
  const data = a.data.map((row) =>
    b.data[0].map((_, j) => clean(row.reduce((s, v, k) => s + v * b.data[k][j], 0))),
  );
  return mat(data);
}
export function matDet(m) {
  if (m.rows !== m.cols) fail(E_DIM);
  const a = m.data.map((r) => r.slice());
  const n = m.rows;
  let det = 1;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) < 1e-14) return 0;
    if (piv !== c) {
      [a[piv], a[c]] = [a[c], a[piv]];
      det = -det;
    }
    det *= a[c][c];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return clean(det);
}
export function matInv(m) {
  if (m.rows !== m.cols) fail(E_DIM);
  const n = m.rows;
  const a = m.data.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) < 1e-12) fail(E_MATH);
    [a[piv], a[c]] = [a[c], a[piv]];
    const d = a[c][c];
    for (let k = 0; k < 2 * n; k++) a[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      for (let k = 0; k < 2 * n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return mat(a.map((r) => r.slice(n).map(clean)));
}
const matTrn = (m) => mat(m.data[0].map((_, j) => m.data.map((r) => r[j])));
const identity = (n) => mat(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));

function matArith(op, a, b) {
  const A = isMat(a);
  const B = isMat(b);
  if (isCx(a) || isCx(b)) fail(E_MATH);
  switch (op) {
    case '+':
    case '−': {
      if (!(A && B)) fail(E_SYNTAX);
      if (a.rows !== b.rows || a.cols !== b.cols) fail(E_DIM);
      const s = op === '+' ? 1 : -1;
      return mat(a.data.map((row, i) => row.map((v, j) => rAdd(v, s * b.data[i][j]))));
    }
    case '×':
      if (A && B) return matMul(a, b);
      return A ? mapMat(a, (v) => chk(clean(v * b))) : mapMat(b, (v) => chk(clean(v * a)));
    case '÷':
      if (!A || B) fail(E_SYNTAX);
      if (b === 0) fail(E_MATH);
      return mapMat(a, (v) => clean(v / b));
    default: {
      if (!A || B) fail(E_SYNTAX);
      if (!Number.isInteger(b)) fail(E_MATH);
      if (a.rows !== a.cols) fail(E_DIM);
      if (b === 0) return identity(a.rows);
      const base = b < 0 ? matInv(a) : a;
      let r = base;
      for (let k = 1; k < Math.abs(b); k++) r = matMul(r, base);
      return r;
    }
  }
}

function arith(op, a, b, ctx) {
  if (isMat(a) || isMat(b)) return matArith(op, a, b);
  if (isCx(a) || isCx(b)) return tidy(cxArith(op, toCx(a), toCx(b)));
  return realArith(op, a, b, ctx);
}

/* --------------------------------- functions ------------------------------ */
const D2R = Math.PI / 180;
const toRad = (x, ctx) => (ctx.angle === 'D' ? x * D2R : x);
const fromRad = (x, ctx) => clean(ctx.angle === 'D' ? x / D2R : x);

function sinA(x, ctx) {
  if (ctx.angle === 'D') {
    const r = x % 360;
    if (r % 180 === 0) return 0;
    if (r === 90 || r === -270) return 1;
    if (r === 270 || r === -90) return -1;
  }
  return tiny(Math.sin(toRad(x, ctx)));
}
function cosA(x, ctx) {
  if (ctx.angle === 'D') {
    const r = Math.abs(x % 360);
    if (r === 0) return 1;
    if (r === 180) return -1;
    if (r === 90 || r === 270) return 0;
  }
  return tiny(Math.cos(toRad(x, ctx)));
}
function tanA(x, ctx) {
  if (ctx.angle === 'D') {
    const r = x % 180;
    if (r === 0) return 0;
    if (Math.abs(r) === 90) fail(E_MATH);
  } else if (Math.abs(Math.cos(x)) < 1e-15) fail(E_MATH);
  return chk(tiny(Math.tan(toRad(x, ctx))));
}

export function fact(n) {
  if (!Number.isInteger(n) || n < 0 || n > 69) fail(E_MATH);
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}
function combOp(op, n, r) {
  n = realOnly(n);
  r = realOnly(r);
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n || n >= 1e10) fail(E_MATH);
  if (op === 'nPr') {
    let v = 1;
    for (let k = 0; k < r; k++) v *= n - k;
    return chk(clean(v));
  }
  const m = Math.min(r, n - r);
  let v = 1;
  for (let k = 1; k <= m; k++) v = (v * (n - m + k)) / k;
  return chk(clean(Math.round(v)));
}

const cxAbs = (z) => Math.hypot(z.re, z.im);
function cxSqrt(z) {
  const r = cxAbs(z);
  const re = Math.sqrt((r + z.re) / 2);
  const im = Math.sqrt((r - z.re) / 2);
  return tidy(cx(re, z.im < 0 ? -im : im));
}
const cxLn = (z) => {
  if (z.re === 0 && z.im === 0) fail(E_MATH);
  return tidy(cx(Math.log(cxAbs(z)), Math.atan2(z.im, z.re)));
};

function callFn(name, v, ctx) {
  if (name === 'Det' || name === 'Trn' || name === 'Inv') {
    if (!isMat(v)) fail(E_SYNTAX);
    return name === 'Det' ? matDet(v) : name === 'Trn' ? matTrn(v) : matInv(v);
  }
  if (isMat(v)) fail(E_MATH);

  if (isCx(v)) {
    const z = tidy(v);
    switch (name) {
      case 'Abs': return clean(cxAbs(z));
      case 'Arg': return fromRad(Math.atan2(z.im, z.re), ctx);
      case 'Conj': return cx(z.re, -z.im);
      case 'ReP': return z.re;
      case 'ImP': return z.im;
      case '√': return cxSqrt(z);
      case 'ln': return cxLn(z);
      case 'log': return tidy(cxDiv(cxLn(z), cx(Math.LN10, 0)));
      default: v = realOnly(z);
    }
  }

  const x = v;
  switch (name) {
    case 'sin': return sinA(x, ctx);
    case 'cos': return cosA(x, ctx);
    case 'tan': return tanA(x, ctx);
    case 'sin⁻¹': if (Math.abs(x) > 1) fail(E_MATH); return fromRad(Math.asin(x), ctx);
    case 'cos⁻¹': if (Math.abs(x) > 1) fail(E_MATH); return fromRad(Math.acos(x), ctx);
    case 'tan⁻¹': return fromRad(Math.atan(x), ctx);
    case 'sinh': return chk(clean(Math.sinh(x)));
    case 'cosh': return chk(clean(Math.cosh(x)));
    case 'tanh': return clean(Math.tanh(x));
    case 'sinh⁻¹': return clean(Math.asinh(x));
    case 'cosh⁻¹': if (x < 1) fail(E_MATH); return clean(Math.acosh(x));
    case 'tanh⁻¹': if (Math.abs(x) >= 1) fail(E_MATH); return clean(Math.atanh(x));
    case 'log':
      if (x === 0) fail(E_MATH);
      if (x < 0) {
        if (ctx.complex) return cx(clean(Math.log10(-x)), clean(Math.PI / Math.LN10));
        fail(E_MATH);
      }
      return clean(Math.log10(x));
    case 'ln':
      if (x === 0) fail(E_MATH);
      if (x < 0) {
        if (ctx.complex) return cx(clean(Math.log(-x)), Math.PI);
        fail(E_MATH);
      }
      return clean(Math.log(x));
    case '√':
      if (x < 0) {
        if (ctx.complex) return cx(0, clean(Math.sqrt(-x)));
        fail(E_MATH);
      }
      return clean(Math.sqrt(x));
    case '∛': return clean(Math.cbrt(x));
    case 'Abs': return Math.abs(x);
    case 'Arg': return fromRad(x < 0 ? Math.PI : 0, ctx);
    case 'Conj':
    case 'ReP': return x;
    case 'ImP': return 0;
    case 'ŷ': {
      const s = ctx.stat;
      if (!s || s.RegA === undefined) fail(E_MATH);
      return clean(s.RegA + s.RegB * x);
    }
    default: return fail(E_SYNTAX);
  }
}

function lookup(n, ctx) {
  switch (n) {
    case 'π': return Math.PI;
    case 'e': return Math.E;
    case 'i':
      if (!ctx.complex) fail(E_MATH);
      return cx(0, 1);
    case 'Ans': return ctx.ans === undefined || ctx.ans === null ? 0 : ctx.ans;
    case 'Ran#': return Math.floor(Math.random() * 1000) / 1000;
    case 'MatA':
    case 'MatB':
    case 'MatC':
    case 'MatAns': {
      const m = ctx.matrices && ctx.matrices[n.slice(3)];
      if (!m) fail(E_DIM);
      return m;
    }
    default:
      if (VAR_NAMES.includes(n)) {
        const v = ctx.vars && ctx.vars[n];
        return v === undefined ? 0 : v;
      }
      if (ctx.stat && ctx.stat[n] !== undefined) return ctx.stat[n];
      return fail(E_MATH);
  }
}

function evalNode(node, ctx) {
  switch (node.k) {
    case 'num': return node.v;
    case 'id': return lookup(node.n, ctx);
    case 'grp': return evalNode(node.a, ctx);
    case 'neg': {
      const v = evalNode(node.a, ctx);
      if (isMat(v)) return mapMat(v, (x) => -x);
      if (isCx(v)) return cx(-v.re, -v.im);
      return v === 0 ? 0 : -v;
    }
    case 'fn': return callFn(node.n, evalNode(node.a, ctx), ctx);
    case 'post': {
      const v = evalNode(node.a, ctx);
      switch (node.op) {
        case '²': return arith('^', v, 2, ctx);
        case '³': return arith('^', v, 3, ctx);
        case '⁻¹': return isMat(v) ? matInv(v) : arith('÷', 1, v, ctx);
        case '!': return fact(realOnly(v));
        default: return arith('÷', v, 100, ctx);
      }
    }
    case 'bin': {
      const a = evalNode(node.a, ctx);
      const b = evalNode(node.b, ctx);
      switch (node.op) {
        case 'nCr':
        case 'nPr': return combOp(node.op, a, b);
        case '⁄': return arith('÷', a, b, ctx);
        case 'ˣ√': {
          const d = realOnly(a);
          if (d === 0) fail(E_MATH);
          return arith('^', b, 1 / d, ctx);
        }
        case '∠': {
          const r = realOnly(a);
          const th = toRad(realOnly(b), ctx);
          return tidy(cx(r * Math.cos(th), r * Math.sin(th)));
        }
        default: return arith(node.op, a, b, ctx);
      }
    }
    case 'store': {
      const v = evalNode(node.a, ctx);
      if (isMat(v)) fail(E_SYNTAX);
      ctx.vars = ctx.vars || {};
      ctx.vars[node.n] = v;
      return v;
    }
    default: return fail(E_SYNTAX);
  }
}

function jsEvaluate(expr, ctx = {}) {
  const v = evalNode(parse(expr), ctx);
  if (typeof v === 'number') return chk(v);
  return v;
}

/* ---------------------------- fractions, surds, π -------------------------- */
export function toFraction(x, maxDen = 9999) {
  if (!Number.isFinite(x)) return null;
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const tol = 1e-12 * Math.max(1, a);
  if (Math.abs(a - Math.round(a)) < tol) return { p: sign * Math.round(a), q: 1 };
  let h0 = 0, h1 = 1, k0 = 1, k1 = 0;
  let b = a;
  for (let i = 0; i < 40; i++) {
    const ai = Math.floor(b);
    const h2 = ai * h1 + h0;
    const k2 = ai * k1 + k0;
    if (k2 > maxDen) return null;
    h0 = h1; h1 = h2; k0 = k1; k1 = k2;
    if (Math.abs(a - h1 / k1) < tol) return h1 > 9999999 ? null : { p: sign * h1, q: k1 };
    const f = b - ai;
    if (f < 1e-15) return null;
    b = 1 / f;
  }
  return null;
}

function surdForm(x) {
  const r = toFraction(x * x, 1000);
  if (!r) return null;
  const n = r.p * r.q;
  if (n > 1e7) return null;
  let sq = 1;
  let rest = n;
  for (let f = 2; f * f <= rest; f++) {
    while (rest % (f * f) === 0) {
      rest /= f * f;
      sq *= f;
    }
  }
  if (rest === 1) return null;
  const g = gcd(sq, r.q);
  const a = sq / g;
  const c = r.q / g;
  const root = `${a === 1 ? '' : a}√${rest}`;
  return `${x < 0 ? '−' : ''}${c === 1 ? root : `${root}⁄${c}`}`;
}

function piForm(x) {
  const f = toFraction(x / Math.PI, 99);
  if (!f || f.p === 0) return null;
  const mag = Math.abs(f.p);
  const num = `${f.p < 0 ? '−' : ''}${mag === 1 ? '' : mag}π`;
  return f.q === 1 ? num : `${num}⁄${f.q}`;
}

/** Exact ("S") representations of a real number, or null when none exists. */
export function exactForms(x) {
  if (!Number.isFinite(x) || Number.isInteger(x) || x === 0) return null;
  const f = toFraction(x);
  if (f && f.q > 1) {
    const sign = f.p < 0 ? '−' : '';
    const p = Math.abs(f.p);
    const improper = `${sign}${p}⁄${f.q}`;
    const whole = Math.floor(p / f.q);
    const mixed = whole > 0 ? `${sign}${whole} ${p - whole * f.q}⁄${f.q}` : null;
    return { improper, mixed };
  }
  const pi = piForm(x);
  if (pi) return { improper: pi, mixed: null };
  const sd = surdForm(x);
  if (sd) return { improper: sd, mixed: null };
  return null;
}

/* ---------------------------------- formatting ---------------------------- */
const stripZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

function sciText(x, digits) {
  const [m, e] = x.toExponential(digits).split('e');
  const mant = digits === 9 ? stripZeros(m) : m;
  return `${mant.replace('-', '−')}×10^${e.replace('+', '').replace('-', '−')}`;
}

/** fmt: { mode: 'norm' | 'fix' | 'sci', digits } */
export function formatReal(x, fmt = { mode: 'norm', digits: 10 }) {
  if (x === 0 || Object.is(x, -0)) return fmt.mode === 'fix' ? (0).toFixed(fmt.digits) : fmt.mode === 'sci' ? sciText(0, fmt.digits - 1 < 0 ? 0 : fmt.digits) : '0';
  const abs = Math.abs(x);
  const neg = x < 0 ? '−' : '';
  if (fmt.mode === 'sci') return sciText(x, fmt.digits);
  if (fmt.mode === 'fix' && abs < 1e10) return (x < 0 ? '−' : '') + abs.toFixed(fmt.digits);
  if (abs >= 1e10 || abs < 1e-9) return sciText(x, 9);
  const e = Math.floor(Math.log10(abs));
  const decimals = Math.min(100, Math.max(0, 9 - e));
  return neg + stripZeros(abs.toFixed(decimals));
}

export function formatComplex(z, fmt, opts = {}) {
  if (opts.polar) {
    const r = cxAbs(z);
    let th = Math.atan2(z.im, z.re);
    if (opts.angle === 'D') th /= D2R;
    return `${formatReal(clean(r), fmt)}∠${formatReal(clean(th), fmt)}`;
  }
  const reS = formatReal(z.re, fmt);
  if (z.im === 0) return reS;
  const imAbs = Math.abs(z.im);
  const imPart = `${imAbs === 1 ? '' : formatReal(imAbs, fmt)}i`;
  if (z.re === 0) return `${z.im < 0 ? '−' : ''}${imPart}`;
  return `${reS}${z.im < 0 ? '−' : '+'}${imPart}`;
}

export function formatMatrix(m, fmt, exact = true) {
  return m.data.map((row) =>
    row.map((v) => {
      const ex = exact ? exactForms(v) : null;
      return ex ? ex.improper.replace('⁄', '/') : formatReal(v, fmt);
    }),
  );
}

/* ------------------------------- equation solver ---------------------------- */
function gauss(rows) {
  const n = rows.length;
  const a = rows.map((r) => r.slice());
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) < 1e-12) fail(E_MATH);
    [a[piv], a[c]] = [a[c], a[piv]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
    }
  }
  return a.map((r, i) => clean(r[n] / r[i]));
}

function solveCubic(a, b, c, d) {
  if (a === 0) fail(E_MATH);
  b /= a; c /= a; d /= a;
  const p = c - (b * b) / 3;
  const q = (2 * b ** 3) / 27 - (b * c) / 3 + d;
  const off = -b / 3;
  const disc = (q * q) / 4 + p ** 3 / 27;
  const scale = Math.max(1, Math.abs(q), Math.abs(p));
  const roots = [];
  if (Math.abs(disc) < 1e-13 * scale * scale) {
    if (Math.abs(p) < 1e-12) roots.push(cx(off, 0), cx(off, 0), cx(off, 0));
    else {
      roots.push(cx((3 * q) / p + off, 0), cx((-3 * q) / (2 * p) + off, 0), cx((-3 * q) / (2 * p) + off, 0));
    }
  } else if (disc > 0) {
    const sq = Math.sqrt(disc);
    const u = Math.cbrt(-q / 2 + sq);
    const v = Math.cbrt(-q / 2 - sq);
    roots.push(cx(u + v + off, 0), cx(-(u + v) / 2 + off, (Math.sqrt(3) / 2) * (u - v)), cx(-(u + v) / 2 + off, (-Math.sqrt(3) / 2) * (u - v)));
  } else {
    const r = Math.sqrt(-(p ** 3) / 27);
    const phi = Math.acos(Math.max(-1, Math.min(1, -q / (2 * r))));
    const m = 2 * Math.cbrt(r);
    for (let k = 0; k < 3; k++) roots.push(cx(m * Math.cos((phi + 2 * Math.PI * k) / 3) + off, 0));
    roots.sort((x, y) => y.re - x.re);
  }
  return roots.map((z) => {
    const t = tidy(z);
    return t.im === 0 ? t.re : t;
  });
}

/**
 * kind: 'lin2' [a1,b1,c1,a2,b2,c2] | 'lin3' [3x4 row-major] |
 *       'quad' [a,b,c] | 'cubic' [a,b,c,d]
 */
function jsSolveEquation(kind, k) {
  switch (kind) {
    case 'lin2': {
      const sol = gauss([[k[0], k[1], k[2]], [k[3], k[4], k[5]]]);
      return [{ label: 'X', value: sol[0] }, { label: 'Y', value: sol[1] }];
    }
    case 'lin3': {
      const sol = gauss([k.slice(0, 4), k.slice(4, 8), k.slice(8, 12)]);
      return [{ label: 'X', value: sol[0] }, { label: 'Y', value: sol[1] }, { label: 'Z', value: sol[2] }];
    }
    case 'quad': {
      const [a, b, c] = k;
      if (a === 0) fail(E_MATH);
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const s = Math.sqrt(disc);
        return [
          { label: 'X₁', value: clean((-b + s) / (2 * a)) },
          { label: 'X₂', value: clean((-b - s) / (2 * a)) },
        ];
      }
      const re = clean(-b / (2 * a));
      const im = clean(Math.sqrt(-disc) / (2 * a));
      return [{ label: 'X₁', value: cx(re, im) }, { label: 'X₂', value: cx(re, -im) }];
    }
    default: {
      const r = solveCubic(k[0], k[1], k[2], k[3]);
      return r.map((value, i) => ({ label: `X${'₁₂₃'[i]}`, value }));
    }
  }
}

/* ----------------------------------- STAT --------------------------------- */
function jsStatSummary(type, xs, ys = []) {
  const n = xs.length;
  if (!n) return null;
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => sum(a) / n;
  const ss = (a) => {
    const m = mean(a);
    return sum(a.map((v) => (v - m) ** 2));
  };
  const out = {
    n,
    'Σx': clean(sum(xs)),
    'Σx²': clean(sum(xs.map((v) => v * v))),
    [X_BAR]: clean(mean(xs)),
    'σx': clean(Math.sqrt(ss(xs) / n)),
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
  };
  if (n > 1) out.sx = clean(Math.sqrt(ss(xs) / (n - 1)));
  if (type === 'linear' && ys.length === n) {
    out['Σy'] = clean(sum(ys));
    out['Σy²'] = clean(sum(ys.map((v) => v * v)));
    out['Σxy'] = clean(sum(xs.map((v, i) => v * ys[i])));
    out['ȳ'] = clean(mean(ys));
    out['σy'] = clean(Math.sqrt(ss(ys) / n));
    if (n > 1) out.sy = clean(Math.sqrt(ss(ys) / (n - 1)));
    const mx = mean(xs);
    const my = mean(ys);
    const sxx = ss(xs);
    const syy = ss(ys);
    const sxy = sum(xs.map((v, i) => (v - mx) * (ys[i] - my)));
    if (n > 1 && sxx > 0) {
      out.RegB = clean(sxy / sxx);
      out.RegA = clean(my - (sxy / sxx) * mx);
      if (syy > 0) out.r = clean(sxy / Math.sqrt(sxx * syy));
    }
  }
  return out;
}

/* ----------------------------------- TABLE -------------------------------- */
function jsBuildTable(fexpr, start, end, step, ctx = {}) {
  parse(fexpr); // surfaces Syntax ERROR before anything else
  if (step === 0 || (end - start) * step < 0) fail(E_MATH);
  const count = Math.floor((end - start) / step + 1e-9) + 1;
  if (count > 30) fail(E_DIM);
  const rows = [];
  for (let k = 0; k < count; k++) {
    const x = clean(start + k * step);
    try {
      const y = realOnly(jsEvaluate(fexpr, { ...ctx, vars: { ...(ctx.vars || {}), X: x } }));
      rows.push({ x, y });
    } catch (err) {
      if (!(err instanceof CalcError)) throw err;
      rows.push({ x, y: null });
    }
  }
  return rows;
}

/* ------------------------------ public interface --------------------------- */
export const engine = {
  evaluate: jsEvaluate,
  solveEquation: jsSolveEquation,
  buildTable: jsBuildTable,
  statSummary: jsStatSummary,
};

/** Swap the JS maths for another implementation (e.g. Rust compiled to WASM). */
export function registerBackend(impl) {
  Object.assign(engine, impl);
}
