# Blood Handbook site

A static handbook site for the Blood programming language, from install to capstone projects. It has no runtime framework and no backend: every page is pre-rendered HTML with CSS and one small JavaScript trigger layer.

## Stack

- Hand-authored CSS with BEM blocks, one module per block, SMACSS cascading order, and light/dark themes driven by `color-scheme` and `light-dark()`.
- JetBrains Mono from Google Fonts.
- Shiki highlighting at build time, with a custom Blood TextMate grammar and paired `blood-light` / `blood-dark` themes.
- Iconoir regular icons, cached as a subset and inlined at build time.
- Markdown lessons rendered with markdown-it plus small directive containers (`:::note`, `:::tip`, `:::trap`, `:::exercise`, `:::answer`).
- Dependency-free browser JS for the theme toggle, drawer, sidebar filter, copy buttons, scroll reveals, and scrollspy.

## Commands

```sh
npm install
npm run build    # builds design-system.html, index.html, lessons/*.html, 404.html
npm run serve    # local preview at http://127.0.0.1:4173
```

`npm run build:site` rebuilds only the handbook pages. `npm run build:design` rebuilds only `design-system.html`.

The build validates the site and exits non-zero on errors: missing lesson Markdown, broken local HTML links, unresolved icon markers, or forbidden non-ASCII characters such as em dashes, en dashes, arrows, curly quotes, and ellipsis characters.

## Source layout

| Path | Purpose |
| --- | --- |
| `content/curriculum.mjs` | Canonical parts, lesson slugs, titles, summaries, and order |
| `content/lessons/*.md` | Lesson Markdown source |
| `src/index.html` | Home page template |
| `src/design-system.html` | Design-system page template |
| `css/base/` | Reset, tokens, typography, animations |
| `css/themes/accent.css` | Blood crimson accent tokens |
| `css/layout/` | Container, lesson grid, page frame |
| `css/modules/` | One stylesheet per BEM block |
| `css/state/states.css` | Shared state classes |
| `js/main.js` | Browser trigger layer |
| `scripts/` | Build, markdown, layout, Shiki grammar/themes, icon cache, preview server |
| `assets/icons/` | Cached Iconoir SVG subset used at build time |
| `design-system.html` | Living visual design system page (built from `src/design-system.html`) |
| `DESIGN.md` | Living design specification |

## Lesson Markdown

- Use `##` sections and `###` sub-sections. Do not add an H1.
- Fence Blood code as ```` ```blood title="src/app.blood" ````. Shell commands use ```` ```bash title="Terminal" ````. `json`, `toml`, and `sql` are also highlighted.
- Callouts: `:::note Title` ... `:::`, `:::tip Title` ... `:::`, `:::trap Title` ... `:::`.
- Exercises use a nested answer:

```text
:::exercise Short title
Prompt text.

:::answer Show solution
Solution text.
:::
:::
```

- Link between lessons with relative file names such as `[Ownership](ownership-borrowing.html)`. Home anchors use `../index.html#curriculum` and `../index.html#capstones`.
- Use plain ASCII characters only. The build fails on em dashes, en dashes, arrows, curly quotes, and ellipsis glyphs.

## Production upload

The site is fully static. Upload these paths to any static host:

- `index.html`
- `404.html`
- `favicon.svg`
- `lessons/` (51 lesson pages)
- `css/`
- `js/`
- `design-system.html` and `DESIGN.md` if you want the living design docs published as well

You do not need to upload `node_modules/`, `scripts/`, `content/`, `src/`, `assets/icons/`, `package.json`, `package-lock.json`, or `README.md`; they are build-time sources only. Configure the host to serve `404.html` for missing paths.

## Automated FTP deploy

`.github/workflows/deploy.yml` builds the site and syncs the production files over FTP when triggered manually from the Actions tab.

Required repository secrets:

- `FTP_SERVER`: FTP host name
- `FTP_USERNAME`: FTP user name
- `FTP_PASSWORD`: FTP password

Optional repository variables:

- `FTP_PROTOCOL`: `ftp` (default), `ftps`, or `ftps-legacy`
- `FTP_PORT`: FTP port, defaults to `21`
- `FTP_SERVER_DIR`: remote upload directory, defaults to `./`

## Theme behavior

Pages declare `<meta name="color-scheme" content="light dark">` and default to the browser preference. The header toggle pins light or dark by updating `localStorage["blood-theme"]` and the meta tag; toggling back to the system value clears the stored override. The inline head script prevents a flash of the wrong theme on reload.
