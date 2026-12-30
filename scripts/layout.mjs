import { parts } from "../content/curriculum.mjs";
import { escapeHtml } from "./icons.mjs";

export const SITE_NAME = "Blood Handbook";
export const SITE_URL = "https://blood-handbook.habibhadi.com";
export const OG_IMAGE_URL = `${SITE_URL}/assets/og-image.png`;
export const SITE_DESCRIPTION =
  "A complete, hands-on Blood tutorial from install to professional projects: language core, ownership, effects, testing, concurrency, packages, CLI apps, HTTP services, native UI, and WebAssembly.";
export const BLOOD_VERSION = "Blood v0.0.27";
export const BLOOD_URL = "https://blood-lang.org";
export const GITHUB_URL = "https://github.com/anomalyco/blood";
export const RELEASES_URL = "https://github.com/anomalyco/blood/releases";
export const INSTALL_URL = "https://blood-lang.org/install.sh";
export const GA_MEASUREMENT_ID = "G-BDLCJKDZHJ";

const GA_SCRIPT = `<!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${GA_MEASUREMENT_ID}');
  </script>`;

const HEAD_SCRIPT = `<script>
    (function () {
      document.documentElement.classList.add("js-enabled");
      try {
        var theme = localStorage.getItem("blood-theme");
        if (theme === "light" || theme === "dark") {
          document.querySelector('meta[name="color-scheme"]').content = theme;
        }
      } catch (error) {}
    })();
  </script>`;

const PART_KEYWORDS = {
  "start-here": "setup getting-started install cli toolchain",
  "language-core": "syntax basics fundamentals types",
  "ownership-memory": "ownership borrowing memory lifetime",
  "effects-errors": "effects errors exceptions result services",
  "testing-verification": "testing tests verification qa",
  concurrency: "async concurrency parallel threads tasks",
  "packages-std": "packages dependencies stdlib standard-library",
  "professional-practice": "production best-practices idioms",
  capstones: "project capstone tutorial build",
  reference: "reference cheatsheet lookup",
};

const LESSON_KEYWORDS = {
  "install-blood": "install setup download curl path hello-world",
  "tour-the-toolchain": "cli commands blood new check test run build lint bench profile pkg",
  "blood-project-layout": "package.blood manifest directory structure layout",
  "files-namespaces-visibility": "modules imports exports pub priv privacy scope",
  "values-types-variables": "primitives int float bool char tuple array slice let mut cast conversion",
  "operators-strings-formatting": "math arithmetic interpolation template format concat",
  "control-flow": "if else match switch loops for while break continue",
  "functions-methods-closures": "fn lambda callback anonymous closure pointer",
  "structs-defaults-update": "record class object struct field method",
  "enums-pattern-matching": "enum variant sum-type union tagged pattern match",
  "option-result": "null none some ok err error-handling unwrap",
  collections: "vec vector list map hashmap dict dictionary set orderedmap array slice sort",
  "text-unicode": "string str utf8 utf-8 char rune split join trim parse",
  "generics-traits": "generics polymorphism interface trait typeclass bounds",
  derives: "macro derive codegen json copy eq show serialization",
  "refinement-types": "validation invariant constraint where dependent",
  "ownership-borrowing": "ownership borrow move lifetime memory",
  "mut-move-views": "mut mutable move view reference pointer",
  "clones-clone-ladder": "clone copy deep-copy to_owned to_vec rc",
  "linear-types-box-shared": "linear affine box heap smart-pointer rc arc shared",
  "bytes-buffers-utf8": "bytes buffer binary io u8 utf8",
  "services-needs-fails-provide": "effects algebraic-effects di dependency-injection capabilities needs fails provide",
  "error-handling": "try catch throw exception propagate question-mark fails result",
  "cleanup-defer-errdefer-budgets": "defer errdefer finally raii resource allocation budget memory",
  "main-args-env-exit-codes": "cli argv args env environment stdin stdout stderr exit host",
  "diagnostics-traps-gotchas": "errors compiler warnings panic trap debug pitfall",
  "unit-tests-asserts-dbg": "testing unit-test assert debug dbg filter",
  "property-tests-shrinking": "testing fuzz quickcheck property-based random tape shrink",
  "deterministic-tests-services": "testing mock stub fake memfs clock random deterministic",
  "model-checking-verify": "testing formal-verification verify tla invariant mutex",
  "incremental-builds-test-selection": "testing cache fast build incremental",
  "tasks-structured-scopes": "async await concurrency spawn task structured-concurrency",
  "racing-cancellation-timeouts": "async concurrency race select cancel timeout deadline",
  "channels-mutex-atomics-shared": "async concurrency channel mpsc lock mutex atomic shared sync",
  "pools-deterministic-scheduling": "async concurrency thread-pool worker scheduler deterministic",
  "packages-dependencies-workspaces": "pkg cargo npm workspace monorepo manifest lockfile",
  "std-tour": "stdlib json time path url regex compress crypto rand sort iter",
  "first-party-packages": "http sql database sqlite ui gui tui terminal logging metrics regex",
  "toolchain-versions-upgrades": "version update upgrade migration rewrite",
  "style-naming-structure": "lint format conventions idioms architecture",
  "performance-bench-profiling": "perf speed optimize benchmark profile simd allocation",
  "ffi-c-abi-libraries": "ffi c abi extern ptr interop native shared-library",
  "wasm-browser-targets": "wasm webassembly browser js javascript web",
  "capstone-cli": "cli command-line terminal args json file io",
  "capstone-json-api": "http api rest server backend web json sql",
  "capstone-web-framework": "http web framework router middleware server",
  "capstone-native-ui": "gui desktop native ui tui terminal app",
  "capstone-wasm-browser": "wasm webassembly browser canvas webgl js",
  "syntax-quick-reference": "syntax cheatsheet grammar keywords",
  "std-cheat-sheet": "stdlib api cheatsheet signatures",
  "glossary-upgrade-notes": "glossary terms vocabulary migration pre-alpha",
};

/**
 * Build searchable domain aliases for a lesson link.
 * @param {string} slug
 * @param {string} partId
 * @returns {string}
 */
function lessonKeywords(slug, partId) {
  const combined = `${PART_KEYWORDS[partId] ?? ""} ${LESSON_KEYWORDS[slug] ?? ""}`.trim();

  if (!combined) {
    return "";
  }

  return [...new Set(combined.split(/\s+/))].join(" ");
}

/**
 * Ensure the main landmark is programmatically focusable for skip-link navigation.
 * @param {string} html
 * @returns {string}
 */
function ensureMainFocusable(html) {
  return html.replace(/<main\b([^>]*)>/, (match, attrs) => {
    if (/\btabindex\s*=/.test(attrs)) {
      return match;
    }

    return `<main${attrs} tabindex="-1">`;
  });
}

/**
 * Serialize JSON-LD safely for embedding in a script tag.
 * @param {object | Array<object>} data
 * @returns {string}
 */
function renderJsonLd(data) {
  if (!data) {
    return "";
  }

  const items = Array.isArray(data) ? data : [data];

  return items
    .map((item) => {
      const json = JSON.stringify(item).replace(/</g, "\\u003c");
      return `\n  <script type="application/ld+json">${json}</script>`;
    })
    .join("");
}

/**
 * Build the HTML document shell for a page.
 * @param {{
 *   title: string,
 *   description: string,
 *   root: string,
 *   body: string,
 *   home?: boolean,
 *   activeNav?: string,
 *   extraStyles?: string[],
 *   extraScripts?: string[],
 *   assetVersions?: Record<string, string>,
 *   canonicalPath?: string | null,
 *   robots?: string,
 *   ogType?: string,
 *   jsonLd?: object | Array<object> | null,
 * }} options
 */
export function renderDocument({
  title,
  description,
  root,
  body,
  home = false,
  activeNav = "",
  extraStyles = [],
  extraScripts = [],
  assetVersions = {},
  canonicalPath = null,
  robots = "index, follow",
  ogType = "website",
  jsonLd = null,
}) {
  const pageTitle = home ? `${SITE_NAME} - Learn Blood from first run to production shape` : `${title} - ${SITE_NAME}`;
  const canonicalUrl =
    canonicalPath === null
      ? null
      : canonicalPath
        ? `${SITE_URL}/${canonicalPath.replace(/^\/+/, "")}`
        : `${SITE_URL}/`;
  const versioned = (path) => (assetVersions[path] ? `${root}${path}?v=${assetVersions[path]}` : `${root}${path}`);
  const styleTags = extraStyles
    .map((href) => `\n  <link rel="stylesheet" href="${versioned(href)}">`)
    .join("");
  const scriptTags = extraScripts
    .map((src) => `\n  <script src="${versioned(src)}" defer></script>`)
    .join("");
  const canonicalTag = canonicalUrl ? `\n  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">` : "";
  const ogUrlTag = canonicalUrl ? `\n  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">` : "";
  const jsonLdTags = renderJsonLd(jsonLd);
  const isLessonPage =
    activeNav === "curriculum" ||
    (typeof canonicalPath === "string" && canonicalPath.startsWith("lessons/")) ||
    body.includes('class="sidebar"');
  const isCurriculumActive = activeNav === "curriculum" || isLessonPage;
  const curriculumClass = isCurriculumActive ? "nav__link nav__link--active" : "nav__link";
  const curriculumAttrs = [
    isCurriculumActive ? ' aria-current="true"' : "",
    home ? " data-section-link" : "",
  ].join("");
  const menuLabel = isLessonPage ? "Open curriculum menu" : "Open site menu";
  const focusableBody = ensureMainFocusable(body);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#e42430">
  ${GA_SCRIPT}
  ${HEAD_SCRIPT}
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="${escapeHtml(robots)}">${canonicalTag}
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">${ogUrlTag}
  <meta property="og:locale" content="en_US">
  <meta property="og:image" content="${escapeHtml(OG_IMAGE_URL)}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Blood Handbook - Learn Blood from first run to production shape">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(OG_IMAGE_URL)}">
  <link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
  <link rel="manifest" href="${root}site.webmanifest">
  <link rel="sitemap" type="application/xml" title="Sitemap" href="${SITE_URL}/sitemap.xml">
  <link rel="alternate" type="text/plain" title="LLMs" href="${SITE_URL}/llms.txt">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&amp;family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;0,700;1,400&amp;display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${versioned("css/main.css")}">${styleTags}
  <script src="${versioned("js/main.js")}" defer></script>${scriptTags}${jsonLdTags}
</head>
<body>

<!-- ======================================== -->
<!-- Start: Skip Link                         -->
<!-- ======================================== -->
<a class="skip-link" href="#main">Skip to content</a>
<!-- End: Skip Link                           -->
<!-- ======================================== -->

<!-- ======================================== -->
<!-- Start: Header / Navigation               -->
<!-- ======================================== -->
<header class="nav" data-nav>
  <div class="nav__inner">
    <a class="nav__brand" href="${root}index.html" aria-label="${SITE_NAME} home">
      <span class="nav__mark" aria-hidden="true">B/</span>
      <span class="nav__name">${SITE_NAME}</span>
    </a>
    <nav class="nav__links" aria-label="Primary">
      <a class="nav__link" href="${root}index.html"${title === SITE_NAME || home ? ' aria-current="page"' : ""}>Start here</a>
      <span class="nav__sep" aria-hidden="true">/</span>
      <a class="${curriculumClass}" href="${root}index.html#curriculum"${curriculumAttrs}>Curriculum</a>
      <span class="nav__sep" aria-hidden="true">/</span>
      <a class="nav__link" href="${root}quiz.html"${activeNav === "quiz" ? ' aria-current="page"' : ""}>Quiz</a>
      <span class="nav__sep" aria-hidden="true">/</span>
      <a class="nav__link" href="${root}playground.html"${activeNav === "playground" ? ' aria-current="page"' : ""}>Playground</a>
      <span class="nav__sep" aria-hidden="true">/</span>
      <a class="nav__link" href="${GITHUB_URL}" target="_blank" rel="noreferrer">GitHub</a>
    </nav>
    <div class="nav__actions">
      <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark theme" title="Switch to dark theme">
        <span class="theme-toggle__icon theme-toggle__icon--sun">{{icon:sun-light}}</span>
        <span class="theme-toggle__icon theme-toggle__icon--moon">{{icon:half-moon}}</span>
      </button>
      <button class="nav__menu" type="button" data-nav-toggle aria-controls="site-drawer" aria-expanded="false" aria-label="${menuLabel}">{{icon:menu}}</button>
    </div>
  </div>
</header>
<!-- End: Header / Navigation                 -->
<!-- ======================================== -->

${focusableBody}

<!-- ======================================== -->
<!-- Start: Footer                            -->
<!-- ======================================== -->
<footer class="footer">
  <div class="container">
    <div class="footer__inner">
      <div class="footer__brand">
        <a class="footer__name" href="${root}index.html" aria-label="${SITE_NAME} home"><span class="nav__mark" aria-hidden="true">B/</span>${SITE_NAME}</a>
        <p class="footer__copy">Independent learning guide for the Blood programming language. Links lead to the official site and source. Blood is pre-alpha and changes without backward compatibility before 1.0; cryptography and TLS are unaudited.</p>
      </div>
      <div class="footer__col">
        <span class="footer__label">Official</span>
        <a class="footer__link" href="${BLOOD_URL}" target="_blank" rel="noreferrer">blood-lang.org</a>
        <a class="footer__link" href="${GITHUB_URL}" target="_blank" rel="noreferrer">GitHub repository</a>
        <a class="footer__link" href="${RELEASES_URL}" target="_blank" rel="noreferrer">Releases</a>
      </div>
      <div class="footer__col">
        <span class="footer__label">Guide</span>
        <a class="footer__link" href="${root}index.html">Start here</a>
        <a class="footer__link" href="${root}index.html#curriculum">Curriculum</a>
        <a class="footer__link" href="${root}quiz.html">Quiz</a>
        <a class="footer__link" href="${root}playground.html">Playground</a>
      </div>
    </div>
    <div class="footer__base">
      <span>${SITE_NAME} - static pages, no account.</span>
      <span>${BLOOD_VERSION} reference build.</span>
    </div>
  </div>
</footer>
<!-- End: Footer                              -->
<!-- ======================================== -->

</body>
</html>
`;
}

/**
 * Link to a lesson from a root page or a lesson page.
 * @param {string} slug
 * @param {{ root: string, isLessonPage?: boolean }} options
 */
export function lessonHref(slug, { root, isLessonPage = false }) {
  return isLessonPage ? `${slug}.html` : `${root}lessons/${slug}.html`;
}

/**
 * Render the mobile drawer dialog with primary links and the curriculum tree.
 * @param {{ root: string, currentSlug?: string | null, isLessonPage?: boolean, home?: boolean, activeNav?: string }} options
 */
export function renderDrawer({ root, currentSlug = null, isLessonPage = false, home = false, activeNav = "" }) {
  const isCurriculumActive = isLessonPage || activeNav === "curriculum";
  const primary = [
    { label: "Start here", href: `${root}index.html`, current: home ? "page" : "" },
    { label: "Curriculum", href: `${root}index.html#curriculum`, current: isCurriculumActive ? "true" : "", sectionLink: home },
    { label: "Quiz", href: `${root}quiz.html`, current: activeNav === "quiz" ? "page" : "" },
    { label: "Playground", href: `${root}playground.html`, current: activeNav === "playground" ? "page" : "" },
    { label: "GitHub", href: GITHUB_URL, external: true },
  ]
    .map((link) => {
      const attrs = [
        link.current ? ` aria-current="${link.current}"` : "",
        link.external ? ' target="_blank" rel="noreferrer"' : "",
        link.sectionLink ? " data-section-link" : "",
      ].join("");
      return `      <a class="drawer__link" href="${link.href}"${attrs}>${escapeHtml(link.label)}</a>`;
    })
    .join("\n");

  const groups = parts
    .map((part) => {
      const lessons = part.lessons
        .map((lesson) => {
          const current = lesson.slug === currentSlug ? ' aria-current="page"' : "";
          const keywords = lessonKeywords(lesson.slug, part.id);
          const keywordsAttr = keywords ? ` data-keywords="${escapeHtml(keywords)}"` : "";
          return `        <a class="drawer__lesson" href="${lessonHref(lesson.slug, { root, isLessonPage })}" data-filter-item${keywordsAttr}${current}>${escapeHtml(lesson.title)}</a>`;
        })
        .join("\n");
      return `      <div class="drawer__group" data-filter-group>
        <span class="drawer__label">${escapeHtml(part.name)}</span>
${lessons}
      </div>`;
    })
    .join("\n");

  return `<!-- ======================================== -->
<!-- Start: Mobile Drawer                     -->
<!-- ======================================== -->
<dialog class="drawer" id="site-drawer" aria-label="Site menu">
  <div class="drawer__panel">
    <div class="drawer__head">
      <span class="drawer__title"><span class="nav__mark" aria-hidden="true">B/</span>${SITE_NAME}</span>
      <button class="button button--icon-square drawer__close" type="button" data-drawer-close aria-label="Close menu">{{icon:xmark}}</button>
    </div>
    <nav class="drawer__links" aria-label="Primary mobile">
${primary}
    </nav>
    <div class="drawer__filter">
      <span class="drawer__filter-icon">{{icon:search}}</span>
      <input class="drawer__input" type="search" placeholder="Filter lessons" aria-label="Filter lessons" aria-controls="drawer-nav" data-filter-input data-filter-target="drawer-nav">
    </div>
    <nav class="drawer__nav" id="drawer-nav" aria-label="Curriculum menu">
${groups}
      <p class="drawer__empty" data-filter-empty role="status" aria-live="polite">No lessons match.</p>
    </nav>
  </div>
</dialog>
<!-- End: Mobile Drawer                       -->
<!-- ======================================== -->`;
}

/**
 * Render the sticky lesson sidebar with filter input and curriculum tree.
 * @param {string} currentSlug
 */
export function renderSidebar(currentSlug) {
  const groups = parts
    .map((part) => {
      const lessons = part.lessons
        .map((lesson) => {
          const current = lesson.slug === currentSlug ? ' aria-current="page"' : "";
          const keywords = lessonKeywords(lesson.slug, part.id);
          const keywordsAttr = keywords ? ` data-keywords="${escapeHtml(keywords)}"` : "";
          return `        <a class="sidebar__link" href="${lesson.slug}.html" data-filter-item${keywordsAttr}${current}>${escapeHtml(lesson.title)}</a>`;
        })
        .join("\n");
      return `      <div class="sidebar__group" data-filter-group>
        <span class="sidebar__label">${escapeHtml(part.name)}</span>
${lessons}
      </div>`;
    })
    .join("\n");

  return `<!-- Start: Sidebar / Curriculum Tree -->
<aside class="sidebar" aria-label="Curriculum">
  <div class="sidebar__filter">
    <span class="sidebar__filter-icon">{{icon:search}}</span>
    <input class="sidebar__input" type="search" placeholder="Filter lessons" aria-label="Filter lessons" aria-controls="sidebar-nav" data-filter-input data-filter-target="sidebar-nav">
  </div>
  <nav class="sidebar__nav" id="sidebar-nav" aria-label="Curriculum lessons">
${groups}
      <p class="sidebar__empty" data-filter-empty role="status" aria-live="polite">No lessons match.</p>
  </nav>
</aside>
<!-- End: Sidebar / Curriculum Tree -->`;
}

/**
 * Render the on-this-page rail.
 * @param {Array<{ id: string, title: string }>} toc
 */
export function renderToc(toc) {
  if (!toc.length) return "";
  const links = toc
    .map((item) => `      <li><a class="toc__link" href="#${item.id}">${escapeHtml(item.title)}</a></li>`)
    .join("\n");
  return `<!-- Start: On This Page Rail -->
<aside class="toc" aria-label="On this page">
  <span class="toc__label">On this page</span>
  <ul class="toc__list">
${links}
  </ul>
</aside>
<!-- End: On This Page Rail -->`;
}

/**
 * Render previous and next lesson cards.
 * @param {{ slug: string, title: string } | null} prev
 * @param {{ slug: string, title: string } | null} next
 */
export function renderPager(prev, next) {
  if (!prev && !next) return "";
  const single = !prev || !next ? " pager--single" : "";
  const prevHtml = prev
    ? `    <a class="pager__item pager__item--prev" href="${prev.slug}.html">
      <span class="pager__label">{{icon:nav-arrow-left}} Previous</span>
      <span class="pager__title">${escapeHtml(prev.title)}</span>
    </a>`
    : "";
  const nextHtml = next
    ? `    <a class="pager__item pager__item--next" href="${next.slug}.html">
      <span class="pager__label">Next {{icon:nav-arrow-right}}</span>
      <span class="pager__title">${escapeHtml(next.title)}</span>
    </a>`
    : "";
  return `<!-- Start: Prev / Next Pager -->
<nav class="pager${single}" aria-label="Lesson navigation">
${[prevHtml, nextHtml].filter(Boolean).join("\n")}
</nav>
<!-- End: Prev / Next Pager -->`;
}

/**
 * Render the home page curriculum index.
 */
export function renderCurriculumIndex() {
  return parts
    .map((part) => {
      const anchor = part.id === "capstones" ? "capstones" : `part-${part.id}`;
      const lessons = part.lessons
        .map(
          (lesson) =>
            `              <li><a class="curriculum__link" href="lessons/${lesson.slug}.html">${escapeHtml(lesson.title)}</a></li>`,
        )
        .join("\n");
      return `          <div class="curriculum__part" id="${anchor}">
            <div>
              <h3 class="curriculum__name">${escapeHtml(part.name)}</h3>
              <p class="curriculum__summary">${escapeHtml(part.summary)}</p>
            </div>
            <ul class="curriculum__lessons">
${lessons}
            </ul>
          </div>`;
    })
    .join("\n");
}

/**
 * Anchor id for a curriculum part on the home page.
 * @param {string} partId
 */
export function partAnchor(partId) {
  return partId === "capstones" ? "capstones" : `part-${partId}`;
}
