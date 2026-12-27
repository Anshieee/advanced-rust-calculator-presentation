# Advanced Rust Calculator (ARC) — Presentation Site

[العربية](#العربية) | [English](#english)

---

## العربية

الموقع التعريفي والتوثيقي الرسمي لمشروع **Advanced Rust Calculator (ARC)** (المرتبط بمرجع المحرك `SC-991`): موقع ثابت (HTML + CSS + JavaScript عادي، بدون أطر عمل) يتضمن آلة حاسبة علمية تفاعلية تعمل داخل المتصفح دون خادم، مع دعم كامل للوضع الليلي والنهاري والتبديل الفوري بين العربية والإنجليزية.

### 1. التشغيل محلياً
```bash
npm install
npm run dev        # http://localhost:5173
```

### 2. البناء للإنتاج
```bash
npm run build      # ينتج dist/index.html (ملف مستقل: HTML + CSS + JS + الخطوط)
npm run preview    # اختياري: معاينة ملف البناء
```
الناتج ملف واحد `dist/index.html` يعمل على أي استضافة ثابتة ويمكن فتحه حتى من القرص مباشرة.

### 3. النشر على GitHub Pages
**الخيار A — بأمر واحد**
```bash
npm run build
npx gh-pages -d dist
```
ثم من المستودع: **Settings → Pages → Branch: `gh-pages` / root**.

**الخيار B — GitHub Actions** (`.github/workflows/pages.yml`)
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

### 4. ✎ العناصر النائبة للتعديل
| ماذا | أين |
| --- | --- |
| الاسم، البريد، روابط GitHub / X / LinkedIn | `src/config.js` (مكان واحد) |
| العنوان النهائي للموقع (`canonical`, `og:url`, JSON-LD) | `index.html` → `<head>` (ابحث عن `YOUR-USERNAME`) |
| صورة المعاينة (`og:image`) | `index.html` → `og:image` (معطّلة حتى إضافة الصورة) |
| أوامر التثبيت (`YOUR-USERNAME`) | `index.html` → القسم 06 |
| صياغة النصوص | `src/i18n.js` |

كل ما يحمل الرمز ✎ في الموقع هو عنصر نائب.

### 5. بنية الملفات
```text
index.html              الهيكل العام، SEO، وربط الملفات
src/
  main.js               نقطة البدء: الثيم، اللغة، القائمة، أزرار النسخ
  i18n.js               قاموس AR / EN وتبديل dir="rtl|ltr"
  config.js             الروابط وبيانات المطوّر ✎
  code-tour.js          جولة الكود (القسم 05) وتلوين Rust
  styles/
    theme.css           متغيرات الثيم الفاتح/الداكن
    main.css            التخطيط والمكونات
    calc.css            مظهر الآلة الحاسبة
  calc/
    engine.js           منطق الحساب (بدون DOM) + نقطة ربط WASM
    machine.js          آلة حالة الحاسبة (المفاتيح، الأوضاع، القوائم)
    keys.js             تعريف المفاتيح وخريطة لوحة المفاتيح
    examples.js         أمثلة سريعة لكل وضع
    ui.js               رسم الشاشة والمفاتيح
```
يُحفظ الثيم في `localStorage["rustcalc.theme"]` واللغة في `localStorage["rustcalc.lang"]`.

### 6. ربط محرك Rust عبر WebAssembly
يمر الحساب عبر `engine` في `src/calc/engine.js`. بعد البناء بـ `wasm-pack build --target web`:
```js
import init, { eval_json } from './pkg/rustcalc.js';
import { registerBackend } from './calc/engine.js';

await init();
registerBackend({
  evaluate: (expr, ctx) => JSON.parse(eval_json(expr, JSON.stringify(ctx))),
});
```
يجب أن ترمي الأخطاء `CalcError` بنوع من: `Syntax ERROR` · `Math ERROR` · `Dim ERROR`.

### 7. لوحة المفاتيح
`Enter` = · `Backspace` DEL · `Esc` AC · الأسهم · `s c t` (`sin`, `cos`, `tan`) · `r` (`√`) · `p` (`π`) · `a` (`Ans`) · `q` (`x²`) · الأحرف الكبيرة `A–F`, `X`, `Y`, `M`. تعمل الاختصارات عندما يكون التركيز داخل الحاسبة.

### 8. المطور والترخيص
* **المطور:** Abderaouf Haneche (`abderaouf-haneche`)
* **الترخيص:** MIT License

---

## English

Official presentation and documentation site for **Advanced Rust Calculator (ARC)** (paired with the `SC-991` engine reference): a static website (plain HTML / CSS / JS, no framework) with a working scientific calculator embedded directly in the page, featuring Light/Dark mode and instant AR/EN localization.

### 1. Run locally
```bash
npm install
npm run dev        # http://localhost:5173
```

### 2. Build for production
```bash
npm run build      # produces dist/index.html (single file: HTML + CSS + JS + fonts)
npm run preview    # optional: serve the built file
```
The output is a single `dist/index.html` that works on any static host (and even from `file://`).

### 3. Deploy to GitHub Pages
**Option A — one command**
```bash
npm run build
npx gh-pages -d dist
```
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
Any other static host (Netlify, Cloudflare Pages, Vercel…): publish `dist/`.

### 4. ✎ Placeholders to edit
| What | Where |
| --- | --- |
| Name, e-mail, GitHub / X / LinkedIn links | `src/config.js` (one place) |
| Final site URL (`canonical`, `og:url`, JSON-LD) | `index.html` → `<head>` (search for `YOUR-USERNAME`) |
| Social preview image (`og:image`) | `index.html` → `og:image` (commented out until added) |
| Install commands (`YOUR-USERNAME`) | `index.html` → Section 06 |
| Copy / wording | `src/i18n.js` |

Everything marked ✎ on the page is a placeholder.

### 5. File map
```text
index.html              Markup, SEO meta, entry links
src/
  main.js               Boot: theme, language, nav, copy buttons
  i18n.js               AR / EN dictionary + dir="rtl|ltr" switcher
  config.js             Links & developer info ✎
  code-tour.js          Code tour (Section 05) + Rust highlighter
  styles/
    theme.css           Light / dark CSS variables
    main.css            Layout & components
    calc.css            Calculator device styling
  calc/
    engine.js           Math logic (no DOM) + WASM hook
    machine.js          Key → state machine
    keys.js             Keypad + keyboard map
    examples.js         One-click examples per mode
    ui.js               LCD / keypad rendering
```
Theme is stored in `localStorage["rustcalc.theme"]`, and language in `localStorage["rustcalc.lang"]`.

### 6. Plugging in the Rust engine (WASM)
All calculation calls go through `engine` in `src/calc/engine.js`. After building with `wasm-pack build --target web`:
```js
import init, { eval_json } from './pkg/rustcalc.js';
import { registerBackend } from './calc/engine.js';

await init();
registerBackend({
  evaluate: (expr, ctx) => JSON.parse(eval_json(expr, JSON.stringify(ctx))),
});
```
Errors must be thrown as `CalcError` with `kind` in: `Syntax ERROR`, `Math ERROR`, `Dim ERROR`.

### 7. Keyboard
`Enter` = · `Backspace` DEL · `Esc` AC · Arrow keys · `s c t` (`sin`, `cos`, `tan`) · `r` (`√`) · `p` (`π`) · `a` (`Ans`) · `q` (`x²`) · Capital letters `A–F`, `X`, `Y`, `M`. Shortcuts are active while the calculator has focus.

### 8. Author & License
* **Author:** Abderaouf Haneche (`abderaouf-haneche`)
* **License:** MIT License
