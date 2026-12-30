# Blood Handbook - Design Specification

This is the living design specification for the Blood handbook site. It documents the chosen direction, tokens, typography, layout, components, motion, build pipeline, and BEM/SMACSS map. Keep it in sync with `design-system.html` and the CSS modules in `css/`.

## Direction

- **Site category**: Minimal Website.
- **Archetype**: Archetype D, Obsidian Void & Atmospheric Tech Minimal (D1/D2 family), adapted into a documentation and tutorial product.
- **Polarity**: Dual theme. Default follows the browser `prefers-color-scheme`; a header toggle pins light or dark and stores the choice in `localStorage` under `blood-theme`. Toggling back to the system value clears the stored override.
- **Scope**: `index.html`, `quiz.html`, `playground.html`, `404.html`, `design-system.html`, plus one page per lesson grouped by parts, with a sticky curriculum sidebar, on-this-page rail, prev/next pager, capstones, and reference pages.
- **Signature ornament**: One only, the Kinetic Hairline Caliper, used for section eyebrows. Budget stays within the approved catalog limit.
- **Accent**: Single Blood crimson `#e42430`, kept to roughly 2 to 6 percent of any screen.
- **Typography**: IBM Plex Sans for prose, display headings, and UI controls; JetBrains Mono for code, inline code, terminal, playground, and technical micro-labels.
- **Layout**: Fluid viewport width with responsive edge gutters, capped at `--layout-max: 120rem` (1920px).
- **Icons**: Official Iconoir regular SVGs, stroke 1.5, cached as a local subset from the npm CDN at build time and inlined. No hand-drawn UI icons.
- **Code highlighting**: Shiki at build time with a custom Blood TextMate grammar and paired `blood-light` / `blood-dark` themes. No runtime highlighting library.

## Theme Switching

- HTML declares `<meta name="color-scheme" content="light dark">`, and `:root` declares `color-scheme: light dark`.
- A tiny inline head script adds `js-enabled` to `<html>` and applies a stored `light` or `dark` override to the meta tag before first paint.
- CSS maps the meta value back to the used color scheme through `:root:has(> head > meta[name="color-scheme"][content="dark"])` and the matching `light` rule. With `content="light dark"` no override applies and the system preference wins.
- All semantic color tokens use `light-dark(raw-light, raw-dark)`.
- The two-state header toggle follows the modern guidance model: target the opposite of the currently rendered scheme; store the value only when it differs from the system preference; clear the stored value when the target matches the system preference. Listen to `matchMedia` change events and cross-tab `storage` events. Icons and labels update from CSS and JS without a reload.
- Shiki output uses `defaultColor: false`, so each token span carries `--shiki-light` and `--shiki-dark` custom properties and one CSS rule picks the right color with `light-dark()`.

## Neutral Palette

Light (`--color-*-light`):

| Token | Value | Use |
| --- | --- | --- |
| `--color-bg` | `#f8f8f6` | Page ground |
| `--color-surface` | `#ffffff` | Panels, cards, tables, inputs |
| `--color-surface-raised` | `#ffffff` | Hover-raised cards |
| `--color-surface-muted` | `#f1f1ee` | Bands, inline code chips, table heads |
| `--color-code-bg` | `#f4f4f1` | Code blocks and terminal |
| `--color-border` | `#e3e3de` | Hairline borders |
| `--color-border-strong` | `rgba(15, 15, 14, 0.24)` | Emphasis borders and outlines |
| `--color-text` | `#111110` | Primary ink |
| `--color-text-secondary` | `#42423e` | Body copy |
| `--color-text-muted` | `#66665f` | Captions and metadata |
| `--color-text-faint` | `#63635d` | Decorative markers, placeholders |
| `--color-overlay` | `rgba(15, 15, 14, 0.045)` | Subtle wash |

Dark (`--color-*-dark`):

| Token | Value | Use |
| --- | --- | --- |
| `--color-bg` | `#070707` | Obsidian ground |
| `--color-surface` | `#0e0e0e` | Panels, cards, tables, inputs |
| `--color-surface-raised` | `#151515` | Hover-raised cards |
| `--color-surface-muted` | `#101010` | Bands, inline code chips, table heads |
| `--color-code-bg` | `#0b0b0b` | Code blocks and terminal |
| `--color-border` | `rgba(255, 255, 255, 0.10)` | Hairline borders |
| `--color-border-strong` | `rgba(255, 255, 255, 0.24)` | Emphasis borders and outlines |
| `--color-text` | `#f2f2ee` | Primary ink |
| `--color-text-secondary` | `#c2c2bb` | Body copy |
| `--color-text-muted` | `#92928b` | Captions and metadata |
| `--color-text-faint` | `#8c8c85` | Decorative markers, placeholders |
| `--color-overlay` | `rgba(255, 255, 255, 0.05)` | Subtle wash |

Semantic tokens resolve with `light-dark()`: `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-surface-muted`, `--color-code-bg`, `--color-border`, `--color-border-strong`, `--color-text`, `--color-text-secondary`, `--color-text-muted`, `--color-text-faint`, `--color-overlay`, and `--color-backdrop`.

Contrast notes: on light, primary ink is about 17.4:1 and muted ink about 5.6:1 against the ground; on dark, primary is about 16.9:1 and muted about 6.2:1. `--color-text-faint` is tuned in both themes for WCAG AA legibility on ground and surface tones. Hairlines are structural, not text, and stay visible in both themes.

## Accent and Semantic Status Tokens

Raw accent values live in `css/themes/accent.css`; semantic status tokens (`--color-success`, `--color-success-ink`, `--color-success-soft`, `--color-warning`, `--color-warning-ink`, `--color-warning-soft`) resolve via `light-dark()` in `css/base/tokens.css` for quiz feedback, callouts, and playground status states.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-accent` | `#e42430` | `#e42430` | Brand mark, primary pill, active marker, syntax keywords |
| `--color-accent-ink` | `#bf121c` | `#ff646d` | Accent text, links, active labels, focus ring |
| `--color-accent-contrast` | `#ffffff` | `#ffffff` | Ink on solid accent fills |
| `--color-accent-soft` | `rgba(228, 36, 48, 0.07)` | `rgba(228, 36, 48, 0.14)` | Current sidebar row, subtle wash |
| `--color-accent-soft-strong` | `rgba(228, 36, 48, 0.16)` | `rgba(228, 36, 48, 0.26)` | Selection, space bars |
| `--color-accent-glow` | `rgba(228, 36, 48, 0.22)` | `rgba(228, 36, 48, 0.38)` | Reserved for glow accents |

Accent ink is tuned per polarity for WCAG AA text contrast: `#bf121c` on light (about 6.0:1 on white) and `#ff646d` on dark (about 6.6:1 on obsidian). White on `#e42430` is 4.57:1 (WCAG AA compliant). Usage rules: brand mark, one CTA, active nav underline, sidebar current marker, focus rings, link underlines, inline link text, eyebrow bead, pulsing live dot, and Shiki keywords. Never use accent for large backgrounds, body copy, or decorative gradients.

## Typography

- **Family**: IBM Plex Sans (weights 300, 400, 500, 600, 700, italic 400) for prose, display headings, and UI controls; JetBrains Mono (weights 400, 500, 600, 700, italic 400) for code blocks, inline code, terminal, playground, and technical micro-labels/chrome. Both loaded from Google Fonts with `display=swap` and preconnect.
- **Base body**: 1rem (`--font-sans`), weight 400, line-height 1.72 in lesson prose, 1.68 in lead copy, letter-spacing 0. Body measure is capped at 70ch (`--article-max`).
- **Headings**: `--font-display` (`var(--font-sans)`), display weight 300 to 500, tight tracking from -0.01em to -0.035em, `text-wrap: balance`. Hero uses weight 300 at `clamp(2.125rem, 4.4vw, 4rem)` so the three title lines fit the left column at desktop and stack cleanly at 390px. Article titles use weight 400 at `clamp(1.75rem, 3.1vw, 2.625rem)`.
- **Micro labels and technical chrome**: 0.6875rem (`--font-mono`), uppercase, tracking 0.09em, muted ink. JetBrains Mono is explicitly pinned on the brand mark, caliper eyebrows, badges, terminal, code blocks (`0.84375rem`), breadcrumbs, article meta, callout/exercise/sidebar/drawer/TOC/pager/footer labels, table headers, playground chrome, and quiz stats/keys/metadata.
- **Numerals**: `font-variant-numeric: tabular-nums` on factual numeric tables and counters; code, quiz stats, and version strings use JetBrains Mono.
- **Ligatures**: disabled (`font-variant-ligatures: none`) on `code, pre, kbd, samp` so code never misreads operators.
- **Fluid scale**: `--text-2xs` 0.6875rem, `--text-xs` 0.8125rem, `--text-sm` 0.875rem, `--text-base` 1rem, `--text-md` clamp(1rem, 1.1vw, 1.125rem), `--text-lg` clamp(1.125rem, 1.35vw, 1.3125rem), `--text-xl` clamp(1.25rem, 1.7vw, 1.5rem), `--text-2xl` clamp(1.625rem, 2.6vw, 2.25rem), `--text-3xl` clamp(2rem, 3.6vw, 3rem), `--text-article` clamp(1.75rem, 3.1vw, 2.625rem), `--text-hero` clamp(2.125rem, 4.4vw, 4rem), `--text-masthead` clamp(2.75rem, 7vw, 5.5rem).
- **Tracking**: `--tracking-tightest` -0.035em, `--tracking-tight` -0.02em, `--tracking-snug` -0.01em, `--tracking-normal` 0, `--tracking-wide` 0.05em, `--tracking-widest` 0.09em.
- **Leading**: `--leading-display` 1.02, `--leading-heading` 1.16, `--leading-snug` 1.38, `--leading-base` 1.68.

## Layout, Spacing, Radius, Hairlines

- **Width**: fluid, `width: 100%`, capped at `--layout-max: 120rem` (1920px). Gutters use `clamp(1.25rem, 3vw, 2.5rem)`.
- **Article measure**: `--article-max: 70ch` caps lesson prose lines for comfortable reading.
- **Nav height**: 4.25rem, sticky, translucent ground with backdrop blur, hairline bottom border, gains solid ground when scrolled.
- **Lesson shell** (`css/layout/grid.css`): one column below 64rem; 17rem sidebar + flexible article at 64rem and up; adds a 13rem on-this-page rail at 75rem and up.
- **Breakpoints**: 40rem mobile tightening, 52rem primary nav collapses to drawer, 64rem sidebar appears, 75rem on-this-page rail appears.
- **Spacing scale**: `--space-1` 0.25rem, `--space-2` 0.5rem, `--space-3` 0.75rem, `--space-4` 1rem, `--space-5` 1.25rem, `--space-6` 1.5rem, `--space-8` 2rem, `--space-10` 2.5rem, `--space-12` 3rem, `--space-16` 4rem, `--space-20` 5rem, `--space-24` 6rem, `--space-28` 7rem, `--space-32` 8rem.
- **Radius**: `--radius-xs` 0.125rem, `--radius-sm` 0.25rem for controls, code blocks, utility buttons, `--radius-md` 0.5rem for cards and panels, `--radius-pill` 9999px for primary CTAs, theme toggle, and badges. No glossy blobs or mixed radius systems.
- **Hairlines**: 1px solid `--color-border` is the default structural separator; `--color-border-strong` marks emphasis and focus-adjacent borders. `px` is reserved for 1px hairlines and focus offsets only; all other sizing uses rem.
- **Shadows**: none. Depth comes from surface tone, hairlines, and typography.

## Components and BEM Map

Every BEM block in HTML has exactly one stylesheet in `css/modules/<block>.css`. Shared modules are imported in SMACSS order in `css/main.css`; page-scoped modules (`playground.css`, `quiz.css`, `ds.css`) are loaded only by their respective pages.

| Block | Module | Notes |
| --- | --- | --- |
| `.skip-link` | `skip-link.css` | Fixed accent skip link, visible on focus |
| `.nav` | `nav.css` | Sticky top bar, brand mark, slash-separated links, menu button |
| `.theme-toggle` | `theme-toggle.css` | Two-state light/dark hairline pill, icons switch through meta color-scheme |
| `.drawer` | `drawer.css` | Modal `<dialog>` navigation with frozen-scroll backdrop and close control |
| `.button` | `button.css` | Primary pill, outline pill, ghost, square, icon square, text link; copy-state icon swap |
| `.badge` | `badge.css` | Status pills, pulsing live dot, plain variant |
| `.ornament` | `ornament.css` | Kinetic Hairline Caliper eyebrow |
| `.code-block` | `code-block.css` | Shiki dual-theme block, title bar, copy control, internal horizontal scroll |
| `.callout` | `callout.css` | Note, tip, trap boxes with a 2px rule |
| `.table` | `table.css` | Hairline data table inside horizontal scroll wrapper |
| `.exercise` | `exercise.css` | Try-it block with native `<details>` answer reveal and rotating plus icon |
| `.form` | `form.css` | Custom inputs, select chevron, date trigger, checkbox, radio, switch |
| `.hero` | `hero.css` | Home typographic stage with terminal anchor |
| `.terminal` | `terminal.css` | Install command panel with copy control |
| `.page-meta` | `page-meta.css` | Fact strip under hero with official links |
| `.paths` | `paths.css` | Four learning-path cards |
| `.curriculum` | `curriculum.css` | Home curriculum index |
| `.flow` | `flow.css` | How-this-guide-works band |
| `.sidebar` | `sidebar.css` | Sticky lesson tree, filter input, current marker |
| `.article` | `article.css` | Lesson header, prose body, inline code chips, links, lists, footer |
| `.toc` | `toc.css` | On-this-page rail with scrollspy `aria-current` |
| `.pager` | `pager.css` | Previous/next lesson cards |
| `.footer` | `footer.css` | Brand note, link columns, base line |
| `.not-found` | `not-found.css` | 404 page title, copy, primary action, and `.not-found__links` recovery links |
| `.pg` | `playground.css` | Page-scoped (`playground.html` only): full-viewport WASM editor, toolbar, and console |
| `.qz` | `quiz.css` | Page-scoped (`quiz.html` only): guided learn-then-quiz hub, question cards, progress |
| `.ds` | `ds.css` | Page-scoped (`design-system.html` only): standalone design-system layout and specimens |

Layout primitives live in `css/layout/`: `.container`, `.lesson-layout`, page frame rules. Base and state rules live in `css/base/` and `css/state/`.

### Component Patterns

- **Nav grammar**: brand mark plus five slash-separated links (`Start here / Curriculum / Quiz / Playground / GitHub`), active page marked with an accent underline (including `Curriculum` on lesson pages), theme toggle and menu button at the right. On screens at or below 52rem the links move into the modal drawer.
- **Hero**: left copy column with caliper eyebrow, light display headline (masked line rise, the word "Blood" in accent ink), lead, and two pill actions. Right column is the install terminal panel as the single visual anchor. No photography above the fold.
- **Learning paths**: four hairline cards in a grid (4 columns, 2 at 80rem, 1 below 48rem) with Iconoir icon tile, title, copy, three-item topic list, and an underlined arrow link. Hover lifts the card 0.1875rem and tints the icon accent.
- **Curriculum index**: two-column list of parts on a muted band; each part names the part and summary on the left and lists lessons as dash-prefixed links on the right. All lesson entries are unnumbered.
- **Sidebar**: filter field with Iconoir search icon, uppercase part labels, dash-prefixed lesson links, current lesson marked with an accent left bar and soft accent wash. Scrolls independently, hidden below 64rem.
- **Article**: semantic breadcrumb (`<nav class="article__crumb">` with `<ol class="article__crumb-list">` showing Curriculum, part name, and lesson position), title, lead, factual meta (reading time, version), prose body capped at `--article-max: 70ch` with hairline-separated H2s, inline code chips, accent-ink underlined links, lists with dash markers, callouts, code blocks, tables, exercises, and a footer with pager.
- **Quiz**: guided track hub and question runner (`quiz.html`, `css/modules/quiz.css`, `js/quiz.js`) backed by build-time Shiki highlighted snippets in `js/quiz-data.js`.
- **Playground**: full-viewport browser editor and output console (`playground.html`, `css/modules/playground.css`, `js/playground.js`) loading `@sigmasd/blood-wasm` on demand.
- **Not found**: `404.html` renders with root-relative `/` asset and navigation paths so nested missing URLs still load styles, scripts, and links, pairing a primary home action with `.not-found__links` recovery links (Install Blood, Curriculum, Quiz, Playground).
- **Code block**: hairline frame with title bar showing the source path, a square copy control that swaps copy to check for 1.6s, and a horizontally scrollable Shiki surface. Shell commands appear in a terminal variant with an accent `$` prompt and a copy button carrying the raw command list.
- **Pager**: two hairline cards, next aligned right; stacks to one column on mobile.
- **Footer**: brand note and two compact link columns on the surface tone, hairline base line with version facts.

## Forms and Custom Controls

- All controls keep native elements and labels.
- **Text and search inputs**: `appearance: none`, hairline border, surface fill, 2.5rem min height, accent focus ring, optional Iconoir leading icon.
- **Select**: native `<select>` with hidden arrow, custom Iconoir `nav-arrow-down` positioned at inline-end.
- **Date**: native `<input type="date">`, native picker indicator hidden, custom Iconoir `calendar` button calling `showPicker()` with focus fallback.
- **Checkbox**: `appearance: none` hairline box filled with accent when checked, with an Iconoir `check` icon sibling revealed on check. Hit area is the full option row at 2.75rem.
- **Radio**: `appearance: none` hairline circle with accent border and inner dot when checked.
- **Switch**: standalone boolean toggles use `<input type="checkbox" role="switch">`, 2.75rem x 1.5rem track, thumb slide at 240ms, accent track when on. Multi-select groups use checkboxes only.
- Sidebar lesson filtering uses a plain text input; it filters by lesson title and hides empty groups.

## Icons and Ornament

- **Library**: Iconoir regular set (MIT), official SVGs cached under `assets/icons/` from `npm/iconoir@7.11.0` and inlined at build time through `{{icon:name}}` markers. Stroke weight is 1.5, inherited from the source SVGs. Icons size from the surrounding font-size with `.icon { width: 1em; height: 1em; }`.
- **Set in use**: menu, xmark, sun-light, half-moon, search, copy, check, nav-arrow-left/right/down, arrow-right, arrow-up-right, calendar, clock, plus, info-circle, warning-triangle, check-circle, flask, refresh, book, code, terminal, github, layers (multiple-pages), external-link (open-new-window), globe, cpu, play, page, sparkles (sparks), flame (fire-flame), monitor (computer), phone (smartphone-device), palette, edit-pencil, eye.
- **Ornament**: Kinetic Hairline Caliper only. Two 1px jaws bracket a neutral rail with a 0.25rem accent bead. On hover or when `data-reveal` becomes visible, jaws open from 1.375rem to 2rem and the bead glides to 1.4375rem. Reduced motion renders it statically open.
- No decorative numbers, index prefixes, or editorial counters anywhere in the UI.

## Motion

- CSS-first, GPU properties only (`transform`, `opacity`).
- Keyframes in `css/base/animations.css`: `blood-rise` masked line rise, `blood-fade-up` micro copy settle, `blood-line-draw` hairline scaleX, `blood-pulse-ring` soft dot ring, `blood-fade-in`.
- First-glance choreography on load: eyebrow and hairline settle, headline lines rise with 90ms stagger over 760ms, lead and badges fade up at 180ms and 280ms, terminal anchor fades in.
- Scroll reveals use `data-reveal` with `IntersectionObserver` adding `.is-visible`. Hiding is gated by `html.js-enabled`, so content is never stuck invisible without JS. Optional `data-reveal-delay` maps to `--reveal-delay`.
- Motion specimen on the design-system page stays paused until its `data-motion-demo` enters the viewport, and can be replayed with the Replay button.
- Micro-interactions run 160ms to 240ms with the `cubic-bezier(0.22, 1, 0.36, 1)` ease; buttons lift 1px, pager/card borders brighten, code copy swaps icons.
- `@media (prefers-reduced-motion: reduce)` collapses animation and transition durations, disables the pulsing ring, reveals all `data-reveal` content, and keeps the caliper statically open.

## JavaScript Trigger Layer

`js/main.js` is dependency-free and loaded with `defer`. It handles:

- Theme toggle: system default, stored override, cross-tab storage sync, media query change sync, label and title updates.
- Header `.is-scrolled` state after 6px scroll.
- Reveal observer for `[data-reveal]` and `[data-motion-demo]`, plus motion replay.
- Modal drawer open/close with `showModal()`, Escape, backdrop click, close button, `aria-expanded`, and scroll lock.
- Sidebar and drawer lesson filters.
- Copy buttons for code blocks and terminal commands with clipboard fallback.
- On-this-page scrollspy setting `aria-current="true"`.
- Custom date trigger calling `showPicker()`.
- Demo form submit prevention.
- Home anchor active states through `data-section-link`.

## Build Pipeline

- `scripts/blood-shiki.mjs` defines the Blood TextMate grammar, `blood-light` and `blood-dark` themes, and the shared Shiki highlighter. Shiki is a build dependency only.
- `scripts/render-code.mjs` renders a complete `.code-block` with title bar, copy control, and Shiki output using `defaultColor: false` for dual-theme CSS variables.
- `scripts/icons.mjs` loads cached Iconoir SVGs and replaces `{{icon:name}}` markers.
- `scripts/build-design-system.mjs` builds `design-system.html` from `src/design-system.html` (replaces code block and icon markers and appends `?v=<hash>` cache-busting query params to `css/main.css`, `css/modules/ds.css`, and `js/main.js`).
- `scripts/markdown.mjs` configures markdown-it with the Blood Shiki fence renderer, table wrapper and scope attributes, external link attributes, heading anchor slugs and TOC collection, and directive containers: `:::note`, `:::tip`, `:::trap`, `:::exercise`, and nested `:::answer`.
- `scripts/layout.mjs` renders the shared document shell: color-scheme meta, no-flash theme script, header, theme toggle, modal drawer, lesson sidebar, on-this-page rail, pager, footer, and the home curriculum index.
- `scripts/build.mjs` builds `index.html`, `quiz.html`, `playground.html`, `404.html` (with root-relative `/` paths), `js/quiz-data.js` (with build-time Shiki highlighted quiz snippets), SEO artifacts (`sitemap.xml`, `robots.txt`, `llms.txt`, `site.webmanifest`), and all 51 lesson pages under `lessons/` from `content/curriculum.mjs` and `content/lessons/<slug>.md`. It computes reading time, replaces Iconoir markers, and validates every generated HTML page (including `design-system.html` when present): it fails on missing lesson files, unresolved markers, broken local HTML links (both relative and root-relative), or forbidden non-ASCII characters such as em dashes and arrows. `--allow-missing` relaxes the missing-lesson check for incremental previews.
- `scripts/serve.mjs` is a local static preview server on `127.0.0.1:4173`.
- Production output is plain HTML, CSS, and JS in the repository root plus `lessons/` and `favicon.svg`. Icons are inlined into the HTML by the build. `node_modules/`, `src/`, `scripts/`, `content/`, and `assets/icons/` are build-time sources and are not required at runtime.

## Accessibility

- Semantic landmarks (`header`, `nav`, `main`, `article`, `aside`, `footer`), skip link, one `h1` per page, logical heading order.
- Focus-visible rings in accent ink on every interactive element; 3:1 or better non-text contrast.
- The mobile drawer is a native modal `<dialog>` with accessible name, close button, Escape, and focus return.
- Custom controls keep native input semantics, labels, keyboard behavior, and visible focus; hit targets are at least 2.75rem on option rows and switches.
- Icon-only buttons carry `aria-label`; decorative icons are `aria-hidden="true"`.
- `prefers-reduced-motion` support throughout. Content is not hidden when JS is unavailable.
- Copy controls announce "Copied" through `aria-label` and swap to a check icon.

## Verification Checklist

- [x] `DESIGN.md` exists at the root and matches implemented tokens and modules.
- [x] Every major HTML section in `design-system.html` is wrapped in `Start:` / `End:` comments.
- [x] Every BEM block prefix in HTML has a matching `css/modules/<block>.css` imported in `css/main.css` (add per-module verification in final QA).
- [x] No inline layout overrides; inline styles are limited to dynamic custom properties (`--ds-swatch`, `--swatch-w`, delays).
- [x] Google Fonts loaded with `display=swap`; IBM Plex Sans and JetBrains Mono active in browser check.
- [x] Icons are official Iconoir SVGs; no ad-hoc UI icons.
- [x] Select, checkbox, radio, date, search, and switch use custom chrome with Iconoir indicators; standalone toggle is a switch.
- [x] First-glance CSS animations run; reduced-motion collapses them.
- [x] rem used for sizing and spacing; px only for 1px hairlines and focus offsets.
- [x] Zero decorative numbers or editorial indices.
- [x] Theme defaults to browser preference; toggle persists and clears correctly (verified light system, dark system, toggle to opposite, toggle back to system).
- [x] Zero horizontal overflow at 1440px and 390px; drawer works on mobile; no console errors.

## Final Build Verification

- **Pages**: `index.html`, `404.html`, `design-system.html`, and 51 lesson pages under `lessons/` built by `scripts/build.mjs`.
- **Links**: 6,472 local href and src targets checked across all 54 pages; 0 broken. No unresolved `{{...}}` markers and no forbidden characters.
- **Modules**: 27 BEM blocks in rendered HTML, each with a matching file in `css/modules/`; all 34 CSS imports resolve; no module file is unused.
- **Code examples**: a snippet harness compiled 129 self-contained Blood blocks with `blood check`; 112 blocks with tests passed `blood test`. Additional fixes applied after the harness: `std.os.args()` index semantics in the tour and cheat sheet, `Option.map` closure move binding, `let` literal annotation in the string example, a test name collision in the demo file, and the linear `Vec.pop_linear` example. `blood check` and `blood test` also pass for the full `logstats` CLI capstone (11 tests) and the complete `repeat_cli` program (3 tests). Package-dependent examples for `http`, `sql`, `verify`, `ui`, `tui`, and `terminal` were not compiled in this environment and are derived from repository READMEs and tests, as noted in their lessons.
- **Browser QA**: tested light and dark themes, system-default detection and toggle persistence, desktop 1440px and mobile 390px layouts, drawer open and filter, sidebar filter, copy button state, on-this-page scrollspy, reduced motion, and 404 page. Home hero renders three lines at desktop and mobile 390px; mobile lessons stack cleanly with hidden sidebar and TOC.
