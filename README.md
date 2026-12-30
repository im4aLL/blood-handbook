# Blood Handbook site

Static handbook site for the Blood programming language, from install to capstone projects. No runtime framework or backend: pre-rendered HTML, hand-authored CSS, and a small browser JS trigger layer.

## Commands

```sh
npm install
npm run build    # builds the site and design system
npm run serve    # preview at http://127.0.0.1:4173
```

`npm run build:site` and `npm run build:design` rebuild only the handbook pages or `design-system.html`. The build exits non-zero on broken local links, missing lesson Markdown, unresolved icons, or forbidden non-ASCII characters (em dashes, en dashes, arrows, curly quotes, ellipsis).

## Stack

- Markdown lessons rendered with markdown-it plus directive callouts and exercises.
- Shiki highlighting at build time with a custom Blood grammar and light/dark themes.
- BEM CSS modules with `color-scheme` / `light-dark()` themes, JetBrains Mono, and inlined Iconoir icons.
- Dependency-free JS for the theme toggle, drawer, sidebar filter, copy buttons, reveals, and scrollspy.

## Writing lessons

Lessons live in `content/lessons/*.md`, with order and metadata in `content/curriculum.mjs`.

- Use `##` sections and `###` sub-sections. Do not add an H1.
- Fence Blood code as ```` ```blood title="src/app.blood" ````. Shell commands use ```` ```bash title="Terminal" ````. `json`, `toml`, and `sql` are also highlighted.
- Callouts: `:::note Title` ... `:::`, `:::tip Title` ... `:::`, `:::trap Title` ... `:::`. Exercises nest a `:::answer Title` ... `:::` block.
- Link between lessons with relative file names, such as `[Ownership](ownership-borrowing.html)`.
- Use plain ASCII only.

## Deploy

The site is fully static. Upload `index.html`, `404.html`, `favicon.svg`, `lessons/`, `css/`, and `js/` to any static host, and serve `404.html` for missing paths. Build-time sources (`src/`, `scripts/`, `content/`, `assets/icons/`, `node_modules/`, manifests) are not needed at runtime. `design-system.html` and `DESIGN.md` are optional.

`.github/workflows/deploy.yml` builds and syncs the site over FTP when run manually from the Actions tab. Configure secrets `FTP_SERVER`, `FTP_USERNAME`, and `FTP_PASSWORD`, plus optional variables `FTP_PROTOCOL`, `FTP_PORT`, and `FTP_SERVER_DIR`.
