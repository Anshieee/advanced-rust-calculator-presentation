# RustCalc · SC-991 — موقع تعريفي بمحرك حساب علمي بـ Rust

موقع ثابت (HTML + CSS + JavaScript عادي، بلا أطر عمل) يعرض مشروع **RustCalc** ويتضمن آلة حاسبة علمية تفاعلية تعمل داخل الصفحة دون خادم.
Static website (plain HTML / CSS / JS, no framework) for **RustCalc**, with a fully working scientific calculator embedded in the page.

---

## 1. التشغيل محلياً · Run locally

```bash
npm install
npm run dev        # http://localhost:5173
```

## 2. البناء · Build

```bash
npm run build      # produces dist/index.html (one self-contained file: HTML + CSS + JS + fonts)
npm run preview    # optional: serve the built file
```

الناتج ملف واحد `dist/index.html` يعمل على أي استضافة ثابتة ويمكن فتحه حتى من القرص مباشرة.
The output is a single `dist/index.html` that works on any static host (and even from `file://`).

## 3. النشر على GitHub Pages · Deploy to GitHub Pages

**Option A — one command**

```bash
npm run build
npx gh-pages -d dist
```

ثم من المستودع: **Settings → Pages → Branch: `gh-pages` / root**.
Then in the repository: **Settings → Pages → Branch: `gh-pages` / root**.

**Option B — GitHub Actions** (`.github/workflows/pages.yml`)

```yaml
name: Deploy site
on: { push: { branches: [main] } }
permissions: { contents: read, pages: write, id-token: write }
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: { name: github-pages, url: ${{ steps.deployment.outputs.page_url }} }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: npm ci && npm run build
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - id: deployment
        uses: actions/deploy-pages@v4
```

أي استضافة ثابتة أخرى (Netlify, Cloudflare Pages, Vercel…): ارفع محتوى `dist/` فقط.
Any other static host (Netlify, Cloudflare Pages, Vercel…): publish `dist/`.

---

## 4. ✎ العناصر النائبة · Placeholders to edit

| ماذا · What | أين · Where |
| --- | --- |
| اسمك، البريد، روابط GitHub / X / LinkedIn · name, e-mail, links | **`src/config.js`** (مكان واحد · one place) |
| العنوان النهائي للموقع · final site URL (`canonical`, `og:url`, JSON-LD) | `index.html` → `<head>` (ابحث عن `YOUR-USERNAME`) |
| صورة المعاينة · social preview image | `index.html` → `og:image` (معطَّل حتى تضيف الصورة · commented out until you add one) |
| أوامر التثبيت · install commands (`YOUR-USERNAME`) | `index.html` → القسم 06 · section 06 |
| صياغة النصوص · any wording | `src/i18n.js` |

كل ما يحمل الرمز ✎ في الموقع هو عنصر نائب.
Everything marked ✎ on the page is a placeholder.

---

## 5. بنية الملفات · File map

```
index.html              الهيكل (HTML) يربط كل شيء · markup, SEO meta, links everything
src/
  main.js               نقطة البدء: الثيم، اللغة، القائمة، النسخ · boot, theme, language, nav, copy buttons
  i18n.js               قاموس AR / EN وتبديل dir="rtl|ltr" · dictionary + language switcher
  config.js             الروابط وبيانات المطوّر ✎ · links & developer details
  code-tour.js          جولة الكود (القسم 05) · code tour tabs + Rust highlighter
  styles/
    theme.css           متغيّرات الثيم الفاتح/الداكن · light / dark CSS variables
    main.css            التخطيط والمكوّنات · layout & components
    calc.css            مظهر الآلة الحاسبة · calculator device
  calc/
    engine.js           منطق الحساب (بلا DOM) + نقطة ربط WASM · maths, no DOM, WASM hook
    machine.js          آلة حالة الحاسبة (المفاتيح، الأوضاع، القوائم) · key → state machine
    keys.js             تعريف المفاتيح وخريطة لوحة المفاتيح · keypad + keyboard map
    examples.js         الأمثلة السريعة لكل وضع · one-click examples
    ui.js               رسم الشاشة والمفاتيح · LCD / keypad rendering
```

الثيم يُحفظ في `localStorage` تحت `rustcalc.theme` واللغة تحت `rustcalc.lang`.
Theme is stored in `localStorage["rustcalc.theme"]`, language in `localStorage["rustcalc.lang"]`.

## 6. ربط محرك Rust عبر WebAssembly · Plugging in the Rust engine

كل ما تحتاجه الواجهة من الحساب يمر عبر الكائن `engine` في `src/calc/engine.js`. بعد بناء المشروع بـ `wasm-pack build --target web`:

```js
import init, { eval_json } from './pkg/rustcalc.js';
import { registerBackend } from './calc/engine.js';

await init();
registerBackend({
  evaluate: (expr, ctx) => JSON.parse(eval_json(expr, JSON.stringify(ctx))),
});
```

يجب أن ترمي الأخطاء `CalcError` برسالة من: `Syntax ERROR` · `Math ERROR` · `Dim ERROR`.
Errors must be thrown as `CalcError` whose `kind` is `Syntax ERROR`, `Math ERROR` or `Dim ERROR`.

## 7. لوحة المفاتيح · Keyboard

`Enter` = · `Backspace` DEL · `Esc` AC · الأسهم/arrows · `s c t` sin cos tan · `r` √ · `p` π · `a` Ans · `q` x² · الحروف الكبيرة/capital letters = A–F X Y M.
تعمل الاختصارات حين يكون التركيز داخل الآلة (اضغط عليها أو انتقل إليها بـ Tab).
Shortcuts are active while the calculator has focus (click it, or reach it with Tab).

## 8. الترخيص · License

MIT.
