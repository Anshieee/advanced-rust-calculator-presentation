/* Section 05 — interactive code tour: tabs, Rust snippets, tiny syntax highlighter. */
import { applyTranslations } from './i18n.js';

const FILES = [
  {
    id: 'lexer',
    name: 'lexer.rs',
    code: `// src/lexer.rs — text → tokens
#[derive(Debug, Clone, PartialEq)]
pub enum Token {
    Num(f64),
    Ident(&'static str), // Ans, π, e, A…F, X, Y, M
    Func(&'static str),  // "sin", "log", "√" …
    Op(char),            // + − × ÷ ^ ( ) ! %
}

// Sorted longest-first: "sin⁻¹(" must be tried before "sin(".
const FUNCS: &[&str] = &["sinh⁻¹(", "sin⁻¹(", "sinh(", "sin(", "log(", "ln(", "√("];

pub fn lex(src: &str) -> Result<Vec<Token>, CalcError> {
    let mut out = Vec::new();
    let mut rest = src.trim_start();
    while !rest.is_empty() {
        if let Some((n, len)) = number(rest)? {
            out.push(Token::Num(n));
            rest = &rest[len..];
        } else if let Some(f) = FUNCS.iter().find(|f| rest.starts_with(**f)) {
            out.push(Token::Func(&f[..f.len() - 1]));
            rest = &rest[f.len()..];
        } else if let Some(op) = rest.chars().next().filter(is_op) {
            out.push(Token::Op(op));
            rest = &rest[op.len_utf8()..];
        } else {
            return Err(CalcError::Syntax);
        }
        rest = rest.trim_start();
    }
    Ok(out)
}`,
  },
  {
    id: 'parser',
    name: 'parser.rs',
    code: `// src/parser.rs — tokens → AST (Pratt parser)
pub enum Expr {
    Num(f64),
    Var(&'static str),
    Unary(char, Box<Expr>),
    Binary(char, Box<Expr>, Box<Expr>),
    Call(&'static str, Box<Expr>),
}

/// (left, right) binding power: the bigger, the tighter.
fn binding_power(op: char) -> Option<(u8, u8)> {
    match op {
        '+' | '−' => Some((1, 2)),
        '×' | '÷' => Some((3, 4)),
        '^' => Some((8, 7)), // right-associative: 2^3^2 = 2^(3^2)
        _ => None,
    }
}

fn expr_bp(p: &mut Parser, min_bp: u8) -> Result<Expr, CalcError> {
    let mut lhs = p.atom()?;
    while let Some(&Token::Op(op)) = p.peek() {
        let Some((l_bp, r_bp)) = binding_power(op) else { break };
        if l_bp < min_bp {
            break;
        }
        p.next();
        let rhs = expr_bp(p, r_bp)?;
        lhs = Expr::Binary(op, Box::new(lhs), Box::new(rhs));
    }
    Ok(lhs)
}`,
  },
  {
    id: 'eval',
    name: 'eval.rs',
    code: `// src/eval.rs — AST → Value
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Real(f64),
    Cplx(Complex),
    Mat(Matrix),
}

pub fn eval(e: &Expr, ctx: &Context) -> Result<Value, CalcError> {
    match e {
        Expr::Num(n) => Ok(Value::Real(*n)),
        Expr::Var(name) => ctx.lookup(name),
        Expr::Unary('−', a) => neg(eval(a, ctx)?),
        Expr::Binary(op, a, b) => binary(*op, eval(a, ctx)?, eval(b, ctx)?),
        Expr::Call(name, a) => call(name, eval(a, ctx)?, ctx),
        _ => Err(CalcError::Syntax),
    }
}

fn binary(op: char, a: Value, b: Value) -> Result<Value, CalcError> {
    use Value::*;
    match (op, a, b) {
        ('÷', Real(_), Real(d)) if d == 0.0 => Err(CalcError::Math),
        ('+', Mat(x), Mat(y)) if x.dims() != y.dims() => Err(CalcError::Dim),
        ('+', Real(x), Real(y)) => Ok(Real(x + y)),
        ('+', Cplx(x), Cplx(y)) => Ok(Cplx(x + y)),
        ('×', Mat(x), Mat(y)) => x.mul(&y).map(Mat),
        _ => Err(CalcError::Syntax),
    }
}`,
  },
  {
    id: 'error',
    name: 'error.rs',
    code: `// src/error.rs — every failure the LCD can show
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CalcError {
    Syntax, // malformed input
    Math,   // no mathematical answer
    Dim,    // sizes do not match
}

impl fmt::Display for CalcError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            CalcError::Syntax => "Syntax ERROR",
            CalcError::Math => "Math ERROR",
            CalcError::Dim => "Dim ERROR",
        })
    }
}

impl std::error::Error for CalcError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn division_by_zero_is_a_math_error() {
        assert_eq!(crate::evaluate("1÷0"), Err(CalcError::Math));
    }
}`,
  },
  {
    id: 'wasm',
    name: 'wasm.rs',
    code: `// src/wasm.rs — the only file that knows about the browser
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn eval_json(expr: &str, ctx_json: &str) -> Result<String, JsValue> {
    let ctx: Context = serde_json::from_str(ctx_json)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;

    match crate::evaluate_with(expr, &ctx) {
        Ok(value) => Ok(serde_json::to_string(&value).unwrap()),
        // the JS side turns this string back into a CalcError
        Err(err) => Err(JsValue::from_str(&err.to_string())),
    }
}

// JavaScript side (src/calc/engine.js):
//
//   import init, { eval_json } from './pkg/rustcalc.js';
//   await init();
//   registerBackend({
//     evaluate: (expr, ctx) => JSON.parse(eval_json(expr, JSON.stringify(ctx))),
//   });`,
  },
];

const RUST_RE =
  /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)')|\b(\d[\d_.]*)\b|\b(pub|fn|let|mut|match|if|else|while|for|in|use|enum|struct|impl|const|return|as|mod|crate|self|Self|Some|None|Ok|Err|break|continue|loop|dyn)\b|\b([A-Z][A-Za-z0-9_]*)\b|\b([a-z_][a-z0-9_]*)(?=[(<!])|(#\[[^\]]*\]|#!\[[^\]]*\])/g;
const CLASSES = ['', 'c', 's', 's', 'n', 'k', 't', 'f', 'a'];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function highlightRust(code) {
  let out = '';
  let last = 0;
  for (const m of code.matchAll(RUST_RE)) {
    out += esc(code.slice(last, m.index));
    const g = m.findIndex((v, i) => i > 0 && v !== undefined);
    out += `<span class="tk-${CLASSES[g]}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

export function mountCodeTour(root) {
  if (!root) return;
  const tabs = root.querySelector('[role="tablist"]');
  const codeEl = root.querySelector('[data-tour-code]');
  const fileEl = root.querySelector('[data-tour-file]');
  const plainEl = root.querySelector('[data-tour-plain]');
  const keyEl = root.querySelector('[data-tour-key]');
  const panel = root.querySelector('[role="tabpanel"]');
  const buttons = [];

  FILES.forEach((f) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.role = 'tab';
    b.id = `tour-tab-${f.id}`;
    b.setAttribute('aria-controls', 'tour-panel');
    b.className = 'tab';
    b.dir = 'ltr';
    b.textContent = f.name;
    b.addEventListener('click', () => select(f.id));
    b.addEventListener('keydown', (e) => {
      const i = FILES.findIndex((x) => x.id === f.id);
      let n = null;
      if (e.key === 'ArrowRight') n = i + 1;
      if (e.key === 'ArrowLeft') n = i - 1;
      if (e.key === 'Home') n = 0;
      if (e.key === 'End') n = FILES.length - 1;
      if (n === null) return;
      e.preventDefault();
      const next = (n + FILES.length) % FILES.length;
      select(FILES[next].id);
      buttons[next].focus();
    });
    tabs.appendChild(b);
    buttons.push(b);
  });

  function select(id) {
    const f = FILES.find((x) => x.id === id);
    buttons.forEach((b, i) => {
      const on = FILES[i].id === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', `tour-tab-${id}`);
    fileEl.textContent = `src/${f.name}`;
    codeEl.innerHTML = highlightRust(f.code);
    plainEl.dataset.i18nHtml = `tour.${id}.p`;
    keyEl.dataset.i18n = `tour.${id}.k`;
    applyTranslations(root);
  }

  select(FILES[0].id);
}
