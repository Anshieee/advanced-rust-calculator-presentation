/* ==========================================================================
 * SC-991 calculator state machine (no DOM).
 * Receives key presses, owns every piece of calculator state (modes, memory,
 * statistics data, matrices …) and produces a plain "view model" that
 * ui.js renders on the LCD.
 * ========================================================================== */
import {
  engine, CalcError, E_MATH, E_DIM, E_SYNTAX, isCx, isMat, mat, clean,
  formatReal, formatComplex, formatMatrix, exactForms, splitTokens, STAT_NAMES,
} from './engine.js';
import { KEY_BY_ID } from './keys.js';

const SUBS = '₀₁₂₃₄₅₆₇₈₉';
const sub = (n) => String(n).split('').map((d) => SUBS[d]).join('');
const STARTERS = new Set(['→', '+', '×', '÷', '^', '²', '³', '⁻¹', '!', '%', '⁄', 'nCr', 'nPr', 'ˣ√', '∠', '×10^']);
const MODE_LABEL = { COMP: 'COMP', CMPLX: 'CMPLX', EQN: 'EQN', MAT: 'MATRIX', TABLE: 'TABLE', STAT: 'STAT' };
const MAX_STAT_ROWS = 40;

const EQN_SPECS = {
  lin2: { rows: 2, cols: 3, head: ['a', 'b', 'c'], title: 'anX+bnY=cn', numbered: true },
  lin3: { rows: 3, cols: 4, head: ['a', 'b', 'c', 'd'], title: 'anX+bnY+cnZ=dn', numbered: true },
  quad: { rows: 1, cols: 3, head: ['a', 'b', 'c'], title: 'aX²+bX+c=0', numbered: false },
  cubic: { rows: 1, cols: 4, head: ['a', 'b', 'c', 'd'], title: 'aX³+bX²+cX+d=0', numbered: false },
};

class LineEditor {
  constructor() {
    this.tokens = [];
    this.pos = 0;
  }
  set(tokens) {
    this.tokens = tokens.slice();
    this.pos = this.tokens.length;
  }
  clear() {
    this.tokens = [];
    this.pos = 0;
  }
  insert(tok, overwrite) {
    if (overwrite && this.pos < this.tokens.length) this.tokens[this.pos] = tok;
    else this.tokens.splice(this.pos, 0, tok);
    this.pos++;
  }
  del() {
    if (this.pos > 0) {
      this.tokens.splice(this.pos - 1, 1);
      this.pos--;
    }
  }
  left() {
    this.pos = Math.max(0, this.pos - 1);
  }
  right() {
    this.pos = Math.min(this.tokens.length, this.pos + 1);
  }
  text() {
    return this.tokens.join('');
  }
  split() {
    return { before: this.tokens.slice(0, this.pos).join(''), after: this.tokens.slice(this.pos).join('') };
  }
}

const newCell = () => ({ src: '', val: null, text: '' });

export class Calculator {
  /** @param {{ t?: (key: string) => string }} opts  `t` localises the few words shown on the LCD */
  constructor({ t = (k) => k } = {}) {
    this.t = t;
    this.listeners = new Set();
    this.mode = 'COMP';
    this.angle = 'D';
    this.fmt = { mode: 'norm', digits: 10 };
    this.on = true;
    this.shift = false;
    this.alpha = false;
    this.hyp = false;
    this.overwrite = false;
    this.ed = new LineEditor();
    this.history = [];
    this.histIdx = 0;
    this.ans = 0;
    this.vars = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0 };
    this.matrices = {};
    this.stat = { type: null, xs: [], ys: [] };
    this.tbl = { expr: '', start: '1', end: '5', step: '1' };
    this.result = null;
    this.error = null;
    this.fresh = false;
    this.exactOn = true;
    this.mixed = false;
    this.polar = false;
    this.view = { type: 'calc' };
  }

  /* --------------------------- subscription ---------------------------- */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.listeners.forEach((fn) => fn(this));
  }

  /* ------------------------------ helpers ------------------------------ */
  ctx(forceReal = false) {
    return {
      angle: this.angle,
      complex: !forceReal && this.mode === 'CMPLX',
      vars: this.vars,
      ans: this.ans,
      matrices: this.matrices,
      stat: this.statVars(),
    };
  }
  statVars() {
    const { type, xs, ys } = this.stat;
    return type && xs.length ? engine.statSummary(type, xs, ys) : null;
  }
  fail(e) {
    this.error = e instanceof CalcError ? e.kind : E_MATH;
    this.result = null;
    this.fresh = false;
    if (!(e instanceof CalcError)) console.error(e);
  }
  describe(v) {
    if (isCx(v)) return formatComplex(v, this.fmt, { polar: this.polar, angle: this.angle });
    const dec = formatReal(v, this.fmt);
    if (this.exactOn && this.fmt.mode === 'norm') {
      const ex = exactForms(v);
      if (ex) return this.mixed && ex.mixed ? ex.mixed : ex.improper;
    }
    return dec;
  }
  cellValue(src) {
    if (!src.trim()) return null;
    const v = engine.evaluate(src, this.ctx(true));
    if (typeof v !== 'number') throw new CalcError(E_MATH);
    return v;
  }
  toCalc() {
    this.view = { type: 'calc' };
  }

  /* ------------------------------- power -------------------------------- */
  powerOn() {
    this.on = true;
    this.ed.clear();
    this.result = null;
    this.error = null;
    this.fresh = false;
    this.toCalc();
  }

  /* ----------------------------- key dispatch --------------------------- */
  press(id) {
    const key = KEY_BY_ID[id];
    if (!key) return;
    this.dispatch(key);
    this.emit();
  }

  dispatch(key) {
    if (!this.on) {
      if (key.id === 'ac') this.powerOn();
      return;
    }
    const id = key.id;
    if (id === 'shift') {
      this.shift = !this.shift;
      return;
    }
    if (id === 'alpha') {
      this.alpha = !this.alpha;
      return;
    }
    if (id === 'hyp' && !this.alpha) {
      this.hyp = !this.hyp;
      return;
    }
    const f = { shift: this.shift, alpha: this.alpha, hyp: this.hyp };
    this.shift = this.alpha = this.hyp = false;
    const keepError = id === 'left' || id === 'right';
    if (this.error && !keepError) this.error = null;
    switch (this.view.type) {
      case 'menu': return this.keyMenu(key, f);
      case 'sheet': return this.keySheet(key, f);
      case 'list': return this.keyList(key, f);
      default: return this.keyCalc(key, f);
    }
  }

  tokenFor(key, f) {
    if (f.alpha) return key.a || null;
    if (f.hyp && key.h) return f.shift ? key.hs : key.h;
    if (f.shift) return key.s || null;
    return key.t || null;
  }

  /* ---------------------------- calculation view ------------------------- */
  keyCalc(key, f) {
    const tok = this.tokenFor(key, f);
    if (tok) return this.insertCalc(tok, key);
    switch (key.id) {
      case 'eq': return this.equals();
      case 'del':
        if (f.shift) {
          this.overwrite = !this.overwrite;
          return undefined;
        }
        this.fresh = false;
        this.result = null;
        return this.ed.del();
      case 'ac':
        if (f.shift) {
          this.on = false;
          return undefined;
        }
        return this.clearAll();
      case 'left':
        if (this.fresh || this.error) {
          this.fresh = false;
          this.error = null;
          this.result = null;
          this.ed.pos = this.ed.tokens.length;
        }
        return this.ed.left();
      case 'right':
        if (this.fresh || this.error) {
          this.fresh = false;
          this.error = null;
          this.result = null;
          this.ed.pos = 0;
          return undefined;
        }
        return this.ed.right();
      case 'up': return this.historyMove(-1);
      case 'down': return this.historyMove(1);
      case 'mode': return f.shift ? this.openSetup() : this.openModeMenu();
      case 'sd': return this.toggleForm(f.shift);
      case 'rcl':
        if (f.shift) this.insertCalc('→', key);
        this.alpha = true;
        return undefined;
      case 'mplus': return this.memory(f.shift ? -1 : 1);
      case 'd1': return f.shift ? this.shiftMenu('STAT') : undefined;
      case 'd2': return f.shift ? this.shiftMenu('CMPLX') : undefined;
      case 'd4': return f.shift ? this.shiftMenu('MAT') : undefined;
      default: return undefined;
    }
  }

  insertCalc(tok, key) {
    if (this.fresh) {
      this.fresh = false;
      const starter = STARTERS.has(tok) || (tok === '−' && key.id !== 'neg');
      if (starter) this.ed.set(['Ans']);
      else this.ed.clear();
    }
    this.result = null;
    this.ed.insert(tok, this.overwrite);
  }

  clearAll() {
    this.ed.clear();
    this.result = null;
    this.error = null;
    this.fresh = false;
    this.histIdx = this.history.length;
  }

  historyMove(dir) {
    if (!this.history.length) return;
    const next = this.histIdx + dir;
    if (next < 0) return;
    this.fresh = false;
    this.result = null;
    if (next >= this.history.length) {
      this.histIdx = this.history.length;
      this.ed.clear();
    } else {
      this.histIdx = next;
      this.ed.set(splitTokens(this.history[next]));
    }
  }

  equals() {
    const expr = this.ed.text();
    if (!expr) return;
    try {
      const v = engine.evaluate(expr, this.ctx());
      this.finishEval(v, expr);
    } catch (e) {
      this.fail(e);
    }
  }

  finishEval(v, expr) {
    this.ans = v;
    if (isMat(v)) this.matrices.Ans = v;
    if (this.history[this.history.length - 1] !== expr) this.history.push(expr);
    if (this.history.length > 30) this.history.shift();
    this.histIdx = this.history.length;
    this.result = v;
    this.fresh = true;
    this.exactOn = !expr.includes('.') && this.mode !== 'STAT' && this.fmt.mode === 'norm';
    if (isMat(v)) this.openMatResult(v);
  }

  memory(sign) {
    try {
      let v = this.ans;
      if (this.ed.text()) v = engine.evaluate(this.ed.text(), this.ctx());
      if (typeof v !== 'number') throw new CalcError(E_MATH);
      this.vars.M = clean(this.vars.M + sign * v);
      this.ans = v;
      this.result = v;
      this.fresh = true;
    } catch (e) {
      this.fail(e);
    }
  }

  toggleForm(shift) {
    if (shift) {
      this.mixed = !this.mixed;
      return;
    }
    if (this.mode === 'CMPLX') this.polar = !this.polar;
    else this.exactOn = !this.exactOn;
  }

  /* --------------------------------- menus -------------------------------- */
  openMenu({ title, items, cols = 2, back }) {
    const prev = this.view;
    this.view = { type: 'menu', title, items, cols, sel: 0, prev, back };
  }
  keyMenu(key) {
    const m = this.view;
    const n = m.items.length;
    switch (key.id) {
      case 'ac': return m.back ? m.back() : (this.view = m.prev && m.prev.type !== 'menu' ? m.prev : { type: 'calc' });
      case 'eq': return this.runMenu(m.sel);
      case 'up': m.sel = (m.sel - m.cols + n) % n; return undefined;
      case 'down': m.sel = (m.sel + m.cols) % n; return undefined;
      case 'left': m.sel = (m.sel - 1 + n) % n; return undefined;
      case 'right': m.sel = (m.sel + 1) % n; return undefined;
      default:
        if (/^[1-9]$/.test(key.t || '') && Number(key.t) <= n) this.runMenu(Number(key.t) - 1);
        return undefined;
    }
  }
  runMenu(i) {
    const m = this.view;
    const item = m.items[i];
    if (!item) return;
    this.view = m.prev && m.prev.type !== 'menu' ? m.prev : { type: 'calc' };
    item.run();
  }

  openModeMenu() {
    this.openMenu({
      title: 'MODE',
      items: Object.keys(MODE_LABEL).map((m) => ({ label: MODE_LABEL[m], run: () => this.setMode(m) })),
    });
  }
  openSetup() {
    const set = (fn) => () => fn();
    this.openMenu({
      title: 'SETUP',
      items: [
        { label: 'Deg', run: set(() => (this.angle = 'D')) },
        { label: 'Rad', run: set(() => (this.angle = 'R')) },
        { label: 'Norm', run: set(() => (this.fmt = { mode: 'norm', digits: 10 })) },
        { label: 'Fix 2', run: set(() => (this.fmt = { mode: 'fix', digits: 2 })) },
        { label: 'Sci 4', run: set(() => (this.fmt = { mode: 'sci', digits: 4 })) },
      ],
    });
  }
  shiftMenu(mode) {
    if (this.mode !== mode) {
      this.setMode(mode);
      return;
    }
    if (mode === 'STAT') this.openStatMenu();
    else if (mode === 'CMPLX') this.openCmplxMenu();
    else this.openMatMenu();
  }

  setMode(m) {
    this.mode = m;
    this.ed.clear();
    this.result = null;
    this.error = null;
    this.fresh = false;
    this.polar = false;
    this.exactOn = true;
    this.toCalc();
    if (m === 'EQN') this.openEqnMenu();
    if (m === 'MAT') this.openMatMenu();
    if (m === 'TABLE') this.openTableSetup();
    if (m === 'STAT') this.openStatTypeMenu();
  }

  openCmplxMenu() {
    const ins = (tok) => () => this.insertCalc(tok, { id: 'menu' });
    this.openMenu({
      title: 'CMPLX',
      items: [
        { label: 'Arg(', run: ins('Arg(') },
        { label: 'Conj(', run: ins('Conj(') },
        { label: 'ReP(', run: ins('ReP(') },
        { label: 'ImP(', run: ins('ImP(') },
        { label: '∠', run: ins('∠') },
        { label: '▶r∠θ', run: () => (this.polar = true) },
        { label: '▶a+bi', run: () => (this.polar = false) },
      ],
    });
  }

  /* ---------------------------------- sheets -------------------------------- */
  openSheet(sh) {
    sh.type = 'sheet';
    sh.ed = new LineEditor();
    sh.r = 0;
    sh.c = 0;
    sh.msg = null;
    sh.fresh = true;
    this.view = sh;
    sh.ed.set(splitTokens(sh.cells[0][0].src || ''));
  }
  makeCells(rows, cols, values) {
    return Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => {
        const v = values && values[r] && values[r][c];
        return v === undefined || v === null ? newCell() : { src: String(v), val: Number(v), text: formatReal(Number(v), this.fmt) };
      }),
    );
  }
  commitCell(sh) {
    const cell = sh.cells[sh.r][sh.c];
    const src = sh.ed.text();
    if (sh.exprCell && sh.exprCell(sh.r, sh.c)) {
      cell.src = src;
      cell.text = src;
      return;
    }
    const val = this.cellValue(src);
    cell.src = src;
    cell.val = val;
    cell.text = val === null ? '' : formatReal(val, this.fmt);
  }
  gotoCell(sh, r, c) {
    try {
      this.commitCell(sh);
    } catch (e) {
      sh.msg = e instanceof CalcError ? e.kind : E_MATH;
      return false;
    }
    sh.msg = null;
    sh.r = r;
    sh.c = c;
    sh.fresh = true;
    sh.ed.set(splitTokens(sh.cells[r][c].src || ''));
    return true;
  }
  keySheet(key, f) {
    const sh = this.view;
    const tok = this.tokenFor(key, f);
    if (tok) {
      sh.msg = null;
      if (sh.fresh) {
        sh.ed.clear();
        sh.fresh = false;
      }
      sh.ed.insert(tok, this.overwrite);
      return undefined;
    }
    switch (key.id) {
      case 'del':
        sh.msg = null;
        if (sh.fresh) sh.ed.clear();
        else sh.ed.del();
        sh.fresh = false;
        return undefined;
      case 'ac': return sh.back();
      case 'mode': return this.openSheetMenu(f.shift);
      case 'up': if (sh.r > 0) this.gotoCell(sh, sh.r - 1, sh.c); return undefined;
      case 'down': if (sh.r < sh.rows - 1) this.gotoCell(sh, sh.r + 1, sh.c); return undefined;
      case 'left':
        if (sh.cols > 1) {
          if (sh.c > 0) this.gotoCell(sh, sh.r, sh.c - 1);
        } else {
          sh.fresh = false;
          sh.ed.left();
        }
        return undefined;
      case 'right':
        if (sh.cols > 1) {
          if (sh.c < sh.cols - 1) this.gotoCell(sh, sh.r, sh.c + 1);
        } else {
          sh.fresh = false;
          sh.ed.right();
        }
        return undefined;
      case 'eq': return this.sheetEnter(sh);
      default: return undefined;
    }
  }
  openSheetMenu(shift) {
    if (shift) this.openSetup();
    else this.openModeMenu();
  }
  sheetEnter(sh) {
    const last = sh.r === sh.rows - 1 && sh.c === sh.cols - 1;
    if (last) {
      if (sh.grow) {
        if (sh.rows >= MAX_STAT_ROWS) {
          sh.msg = E_DIM;
          return;
        }
        try {
          this.commitCell(sh);
        } catch (e) {
          sh.msg = e instanceof CalcError ? e.kind : E_MATH;
          return;
        }
        sh.cells.push(Array.from({ length: sh.cols }, newCell));
        sh.rows++;
        this.gotoCell(sh, sh.rows - 1, 0);
        return;
      }
      try {
        this.commitCell(sh);
      } catch (e) {
        sh.msg = e instanceof CalcError ? e.kind : E_MATH;
        return;
      }
      sh.msg = null;
      sh.onDone();
      return;
    }
    if (sh.c < sh.cols - 1) this.gotoCell(sh, sh.r, sh.c + 1);
    else this.gotoCell(sh, sh.r + 1, 0);
  }
  sheetValues(sh) {
    return sh.cells.map((row) => row.map((c) => (c.val === null ? 0 : c.val)));
  }

  /* ----------------------------------- lists --------------------------------- */
  openList(l) {
    l.type = 'list';
    l.scroll = 0;
    this.view = l;
  }
  keyList(key, f) {
    const l = this.view;
    const total = l.rowsFn().length;
    const vis = l.head ? 3 : 4;
    switch (key.id) {
      case 'up': l.scroll = Math.max(0, l.scroll - 1); return undefined;
      case 'down': l.scroll = Math.min(Math.max(0, total - vis), l.scroll + 1); return undefined;
      case 'sd': return this.toggleForm(f.shift);
      case 'mode': return this.openSheetMenu(f.shift);
      case 'ac':
      case 'eq': return l.back();
      default:
        if (l.closeOnAny) {
          l.back();
          return this.keyCalc(key, f);
        }
        return undefined;
    }
  }

  /* ------------------------------------- EQN -------------------------------------- */
  openEqnMenu() {
    this.openMenu({
      title: 'EQN',
      cols: 1,
      items: [
        { label: 'anX+bnY=cn', run: () => this.startEqn('lin2') },
        { label: 'anX+bnY+cnZ=dn', run: () => this.startEqn('lin3') },
        { label: 'aX²+bX+c=0', run: () => this.startEqn('quad') },
        { label: 'aX³+bX²+cX+d=0', run: () => this.startEqn('cubic') },
      ],
      back: () => this.toCalc(),
    });
  }
  startEqn(kind, values) {
    const spec = EQN_SPECS[kind];
    const grid = values ? Array.from({ length: spec.rows }, (_, r) => values.slice(r * spec.cols, (r + 1) * spec.cols)) : null;
    const sh = {
      title: spec.title,
      head: spec.head,
      rows: spec.rows,
      cols: spec.cols,
      cells: this.makeCells(spec.rows, spec.cols, grid),
      rowHead: (r) => (spec.numbered ? String(r + 1) : ''),
      labelFn: (r, c) => `${spec.head[c]}${spec.numbered ? sub(r + 1) : ''}`,
      back: () => this.toCalc(),
      onDone: () => this.solveEqn(kind, sh),
    };
    this.openSheet(sh);
    if (values) this.solveEqn(kind, sh);
  }
  solveEqn(kind, sh) {
    try {
      const flat = this.sheetValues(sh).flat();
      const sol = engine.solveEquation(kind, flat);
      this.exactOn = true;
      this.openList({
        title: EQN_SPECS[kind].title,
        head: null,
        rowsFn: () => sol.map((s) => [`${s.label}=`, this.describe(s.value)]),
        back: () => (this.view = sh),
      });
    } catch (e) {
      sh.msg = e instanceof CalcError ? e.kind : E_MATH;
    }
  }

  /* ----------------------------------- TABLE ------------------------------------- */
  openTableSetup(autorun) {
    const labels = ['f(X)=', 'Start', 'End', 'Step'];
    const sh = {
      title: 'TABLE',
      head: null,
      rows: 4,
      cols: 1,
      cells: this.makeCells(4, 1, null),
      exprCell: (r) => r === 0,
      rowHead: (r) => labels[r],
      labelFn: (r) => labels[r].replace('=', ''),
      back: () => this.toCalc(),
      onDone: () => this.runTable(sh),
    };
    const seed = [this.tbl.expr, this.tbl.start, this.tbl.end, this.tbl.step];
    seed.forEach((s, r) => {
      sh.cells[r][0] = r === 0 ? { src: s, val: null, text: s } : { src: s, val: Number(s), text: formatReal(Number(s), this.fmt) };
    });
    this.openSheet(sh);
    if (autorun) this.runTable(sh);
  }
  runTable(sh) {
    try {
      const expr = sh.cells[0][0].src;
      const [start, end, step] = [1, 2, 3].map((r) => sh.cells[r][0].val);
      if (start === null || end === null || step === null) throw new CalcError(E_MATH);
      this.tbl = { expr, start: String(start), end: String(end), step: String(step) };
      const rows = engine.buildTable(expr, start, end, step, this.ctx(true));
      this.openList({
        title: `f(X)=${expr}`,
        head: ['X', 'f(X)'],
        rowsFn: () => rows.map((r) => [formatReal(r.x, this.fmt), r.y === null ? 'ERROR' : formatReal(r.y, this.fmt)]),
        back: () => (this.view = sh),
      });
    } catch (e) {
      sh.msg = e instanceof CalcError ? e.kind : E_MATH;
    }
  }

  /* ----------------------------------- MATRIX ------------------------------------ */
  openMatMenu() {
    const insert = (tok) => () => this.insertCalc(tok, { id: 'menu' });
    const edit = (n) => () => this.openMatDim(n);
    this.openMenu({
      title: 'MATRIX',
      items: [
        { label: `${this.t('lcd.edit')} MatA`, run: edit('A') },
        { label: `${this.t('lcd.edit')} MatB`, run: edit('B') },
        { label: `${this.t('lcd.edit')} MatC`, run: edit('C') },
        { label: 'MatA', run: insert('MatA') },
        { label: 'MatB', run: insert('MatB') },
        { label: 'MatC', run: insert('MatC') },
        { label: 'MatAns', run: insert('MatAns') },
        { label: 'Det(', run: insert('Det(') },
        { label: 'Trn(', run: insert('Trn(') },
        { label: 'Inv(', run: insert('Inv(') },
      ],
      back: () => this.toCalc(),
    });
  }
  openMatDim(name) {
    const cur = this.matrices[name];
    const sh = {
      title: `Mat${name}`,
      head: ['m', 'n'],
      rows: 1,
      cols: 2,
      cells: this.makeCells(1, 2, [[cur ? cur.rows : 2, cur ? cur.cols : 2]]),
      rowHead: () => '',
      labelFn: (r, c) => (c === 0 ? 'm' : 'n'),
      back: () => this.toCalc(),
      onDone: () => {
        const [m, n] = sh.cells[0].map((c) => c.val);
        if (![m, n].every((v) => Number.isInteger(v) && v >= 1 && v <= 4)) {
          sh.msg = E_MATH;
          return;
        }
        this.openMatData(name, m, n);
      },
    };
    this.openSheet(sh);
  }
  openMatData(name, m, n) {
    const cur = this.matrices[name];
    const vals = Array.from({ length: m }, (_, r) => Array.from({ length: n }, (_, c) => (cur && cur.data[r] && cur.data[r][c] !== undefined ? cur.data[r][c] : 0)));
    const sh = {
      title: `Mat${name} ${m}×${n}`,
      head: Array.from({ length: n }, (_, c) => String(c + 1)),
      rows: m,
      cols: n,
      cells: this.makeCells(m, n, vals),
      rowHead: (r) => String(r + 1),
      labelFn: (r, c) => `${name}${sub(r + 1)}${sub(c + 1)}`,
      back: () => this.toCalc(),
      onDone: () => {
        this.matrices[name] = mat(this.sheetValues(sh));
        this.result = null;
        this.toCalc();
      },
    };
    this.openSheet(sh);
  }
  openMatResult(v) {
    this.openList({
      title: 'MatAns',
      head: null,
      closeOnAny: true,
      rowsFn: () => formatMatrix(v, this.fmt, this.exactOn),
      back: () => this.toCalc(),
    });
  }

  /* ------------------------------------- STAT ------------------------------------- */
  openStatTypeMenu() {
    this.openMenu({
      title: 'STAT',
      cols: 1,
      items: [
        { label: '1-VAR', run: () => this.openStatEditor('1var') },
        { label: 'A+BX', run: () => this.openStatEditor('linear') },
      ],
      back: () => this.toCalc(),
    });
  }
  openStatEditor(type) {
    if (this.stat.type !== type) this.stat = { type, xs: [], ys: [] };
    const cols = type === 'linear' ? 2 : 1;
    const n = Math.max(1, this.stat.xs.length);
    const values = Array.from({ length: n }, (_, i) => (this.stat.xs.length ? [this.stat.xs[i], type === 'linear' ? this.stat.ys[i] : undefined] : []));
    const sh = {
      title: type === 'linear' ? 'STAT A+BX' : 'STAT 1-VAR',
      head: cols === 2 ? ['X', 'Y'] : ['X'],
      rows: n,
      cols,
      grow: true,
      cells: this.makeCells(n, cols, values),
      rowHead: (r) => String(r + 1),
      labelFn: (r, c) => `${'XY'[c]}${sub(r + 1)}`,
      back: () => this.finishStat(sh, type),
      onDone: () => {},
    };
    this.openSheet(sh);
  }
  finishStat(sh, type) {
    try {
      this.commitCell(sh);
    } catch (e) {
      sh.msg = e instanceof CalcError ? e.kind : E_MATH;
      return;
    }
    const xs = [];
    const ys = [];
    for (const row of sh.cells) {
      const filled = row.map((c) => c.val !== null);
      if (!filled.some(Boolean)) continue;
      if (!filled.every(Boolean)) {
        sh.msg = E_DIM;
        return;
      }
      xs.push(row[0].val);
      if (type === 'linear') ys.push(row[1].val);
    }
    this.stat = { type, xs, ys };
    this.result = null;
    this.toCalc();
  }
  openStatMenu() {
    if (!this.stat.type) {
      this.openStatTypeMenu();
      return;
    }
    const linear = this.stat.type === 'linear';
    const ins = (tok) => () => this.insertCalc(tok, { id: 'menu' });
    const names = linear ? STAT_NAMES : STAT_NAMES.slice(0, 8);
    const items = [
      { label: this.t('lcd.data'), run: () => this.openStatEditor(this.stat.type) },
      { label: this.t('lcd.type'), run: () => this.openStatTypeMenu() },
      ...names.map((n) => ({ label: n, run: ins(n) })),
    ];
    if (linear) items.push({ label: 'ŷ(', run: ins('ŷ(') });
    this.openMenu({ title: 'STAT', items, back: () => this.toCalc() });
  }

  /* ------------------------------ programmatic examples --------------------------- */
  beginExample() {
    this.angle = 'D';
    this.fmt = { mode: 'norm', digits: 10 };
    this.mixed = false;
    this.overwrite = false;
    this.shift = this.alpha = this.hyp = false;
    this.powerOn();
  }
  exampleCalc(mode, expr) {
    this.beginExample();
    this.setMode(mode);
    this.ed.set(splitTokens(expr));
    this.equals();
    this.emit();
  }
  exampleEqn(kind, values) {
    this.beginExample();
    this.setMode('EQN');
    this.startEqn(kind, values);
    this.emit();
  }
  exampleMatrix(defs, expr) {
    this.beginExample();
    this.setMode('MAT');
    this.toCalc();
    Object.entries(defs).forEach(([n, data]) => (this.matrices[n] = mat(data)));
    this.ed.set(splitTokens(expr));
    this.equals();
    this.emit();
  }
  exampleTable(expr, start, end, step) {
    this.beginExample();
    this.setMode('TABLE');
    this.tbl = { expr, start: String(start), end: String(end), step: String(step) };
    this.openTableSetup(true);
    this.emit();
  }
  exampleStat(type, xs, ys, expr) {
    this.beginExample();
    this.setMode('STAT');
    this.stat = { type, xs, ys: ys || [] };
    this.toCalc();
    this.ed.set(splitTokens(expr));
    this.equals();
    this.emit();
  }

  /* --------------------------------- view model ----------------------------------- */
  indicators() {
    const v = this.view;
    let up = false;
    let down = false;
    if (v.type === 'calc') {
      up = this.histIdx > 0;
      down = this.histIdx < this.history.length - 1;
    } else if (v.type === 'list') {
      const vis = v.head ? 3 : 4;
      up = v.scroll > 0;
      down = v.scroll + vis < v.rowsFn().length;
    } else if (v.type === 'sheet') {
      up = v.r > 0;
      down = v.r < v.rows - 1;
    }
    return {
      shift: this.shift, alpha: this.alpha, hyp: this.hyp,
      D: this.angle === 'D', R: this.angle === 'R',
      CMPLX: this.mode === 'CMPLX', STAT: this.mode === 'STAT', EQN: this.mode === 'EQN',
      MAT: this.mode === 'MAT', TABLE: this.mode === 'TABLE',
      M: this.vars.M !== 0, FIX: this.fmt.mode === 'fix', SCI: this.fmt.mode === 'sci',
      INS: this.overwrite, up, down,
    };
  }

  getView() {
    const base = { ind: this.indicators(), mode: this.mode };
    if (!this.on) return { ...base, kind: 'off' };
    const v = this.view;
    if (v.type === 'menu') return { ...base, ...this.menuView(v) };
    if (v.type === 'sheet') return { ...base, ...this.sheetView(v) };
    if (v.type === 'list') return { ...base, ...this.listView(v) };
    return { ...base, ...this.calcView() };
  }

  calcView() {
    const { before, after } = this.ed.split();
    let line2;
    if (this.error) line2 = { kind: 'error', text: this.error };
    else if (this.result !== null && this.result !== undefined) {
      line2 = { kind: 'result', text: isMat(this.result) ? 'MatAns' : this.describe(this.result) };
    } else line2 = { kind: 'idle', text: '0' };
    return {
      kind: 'calc',
      line1: { before, after, cursor: !this.fresh, overwrite: this.overwrite },
      line2,
      toggle: this.result !== null && !isMat(this.result),
    };
  }

  menuView(m) {
    const pageSize = m.cols * 4;
    const start = Math.floor(m.sel / pageSize) * pageSize;
    const items = m.items.slice(start, start + pageSize).map((it, i) => ({ n: start + i + 1, label: it.label, on: start + i === m.sel }));
    return { kind: 'menu', title: m.title, cols: m.cols, items };
  }

  sheetView(sh) {
    const vis = 3;
    const start = Math.min(Math.max(0, sh.r - 1), Math.max(0, sh.rows - vis));
    const rows = [];
    for (let r = start; r < Math.min(sh.rows, start + vis); r++) {
      rows.push({
        h: sh.rowHead(r),
        cells: sh.cells[r].map((cell, c) => {
          const active = r === sh.r && c === sh.c;
          return { t: active ? sh.ed.text() : cell.text || (sh.grow ? '' : '0'), on: active };
        }),
      });
    }
    const { before, after } = sh.ed.split();
    return {
      kind: 'grid',
      title: sh.title,
      edit: { label: sh.labelFn(sh.r, sh.c), before, after, fresh: sh.fresh },
      head: sh.head,
      rows,
      msg: sh.msg,
      ncols: sh.cols,
    };
  }

  listView(l) {
    const all = l.rowsFn();
    const vis = l.head ? 3 : 4;
    const rows = all.slice(l.scroll, l.scroll + vis).map((cells) => ({ h: null, cells: cells.map((t) => ({ t, on: false })) }));
    return { kind: 'grid', title: l.title, edit: null, head: l.head, rows, msg: null, ncols: all[0] ? all[0].length : 1, list: true };
  }

  /** Plain-text summary used for the aria-live region. */
  speak() {
    const v = this.getView();
    if (v.kind === 'calc') return v.line2.kind === 'idle' ? '' : v.line2.text;
    if (v.kind === 'grid') return `${v.title}: ${v.rows.map((r) => r.cells.map((c) => c.t).join(' ')).join('; ')}`;
    return '';
  }
}

export { E_SYNTAX };
