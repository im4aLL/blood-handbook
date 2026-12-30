import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, posix, relative } from "node:path";
import { getLessons, parts } from "../content/curriculum.mjs";
import { createMarkdownRenderer } from "./markdown.mjs";
import { highlightCode } from "./blood-shiki.mjs";
import { escapeHtml, replaceIcons } from "./icons.mjs";
import {
  BLOOD_URL,
  BLOOD_VERSION,
  GITHUB_URL,
  RELEASES_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  renderCurriculumIndex,
  renderDocument,
  renderDrawer,
  renderPager,
  renderSidebar,
  renderToc,
  partAnchor,
} from "./layout.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LESSONS_DIR = join(ROOT, "lessons");
const CONTENT_DIR = join(ROOT, "content", "lessons");
const ALLOW_MISSING = process.argv.includes("--allow-missing");
const FORBIDDEN_CHARS = /[\u2014\u2013\u2192\u2190\u2194\u21d2\u2022\u2026\u201c\u201d\u2018\u2019]/;

/**
 * Count words for an approximate reading time, excluding fenced code and directive markers.
 * @param {string} markdown
 */
function readingMinutes(markdown) {
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/:::[a-zA-Z-]*(?:\s+.*)?/g, " ")
    .replace(/[#>*`_\-|]/g, " ");
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

/**
 * Extract all local .html href targets from an HTML document.
 * @param {string} html
 * @returns {string[]}
 */
function localHtmlLinks(html) {
  const links = [];

  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1];

    if (!href || href.startsWith("#") || href.startsWith("//") || /^(?:https?:|mailto:)/.test(href)) {
      continue;
    }

    const clean = href.split("#")[0].split("?")[0];

    if (!clean.endsWith(".html")) {
      continue;
    }

    links.push(clean);
  }

  return links;
}

/**
 * Resolve a local HTML href relative to the repository root.
 * @param {string} file
 * @param {string} link
 * @returns {string}
 */
function resolveLocalLink(file, link) {
  if (link.startsWith("/")) {
    return posix.normalize(link.slice(1));
  }

  return posix.normalize(posix.join(posix.dirname(file), link));
}

async function hashFile(absPath) {
  const buf = await readFile(absPath);
  return createHash("sha256").update(buf).digest("hex").slice(0, 8);
}

async function hashCssTree(dir, exclude = new Set()) {
  const hash = createHash("sha256");
  async function walk(current) {
    const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = join(current, entry.name);
      const rel = relative(ROOT, full).replace(/\\/g, "/");
      if (exclude.has(rel)) continue;
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith(".css")) {
        hash.update(rel);
        hash.update(await readFile(full));
      }
    }
  }
  await walk(dir);
  return hash.digest("hex").slice(0, 8);
}

/**
 * Return YYYY-MM-DD from a file's mtime, falling back to today's UTC date.
 * @param {string} absPath
 */
async function lastModDate(absPath) {
  try {
    const info = await stat(absPath);
    return info.mtime.toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Escape XML special characters.
 * @param {string} value
 */
function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Build sitemap.xml from generated pages.
 * @param {Array<{ loc: string, lastmod: string, changefreq: string, priority: string }>} entries
 */
function buildSitemapXml(entries) {
  const urls = entries
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
    <changefreq>${escapeXml(entry.changefreq)}</changefreq>
    <priority>${escapeXml(entry.priority)}</priority>
  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/**
 * Build robots.txt.
 */
function buildRobotsTxt() {
  return `User-agent: *
Allow: /
Disallow: /design-system.html

Sitemap: ${SITE_URL}/sitemap.xml
`;
}

/**
 * Build llms.txt summarizing the handbook and listing every built lesson.
 * @param {Set<string>} builtSlugs
 */
function buildLlmsTxt(builtSlugs) {
  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `Reference toolchain: ${BLOOD_VERSION}. Blood is pre-alpha and may change without backward compatibility before 1.0.`,
    "",
    "## Official links",
    "",
    `- [Blood official site](${BLOOD_URL})`,
    `- [Blood GitHub repository](${GITHUB_URL})`,
    `- [Blood releases](${RELEASES_URL})`,
    "",
    "## Interactive tools",
    "",
    `- [Home & curriculum index](${SITE_URL}/): Overview and ordered learning path.`,
    `- [Language Quiz](${SITE_URL}/quiz.html): Guided quizzes covering syntax, ownership, effects, testing, and concurrency.`,
    `- [Playground](${SITE_URL}/playground.html): Typecheck and evaluate Blood programs in the browser via @sigmasd/blood-wasm.`,
  ];

  for (const part of parts) {
    const partLessons = part.lessons.filter((lesson) => builtSlugs.has(lesson.slug));
    if (!partLessons.length) continue;
    lines.push("", `## ${part.name}`, "");
    for (const lesson of partLessons) {
      lines.push(`- [${lesson.title}](${SITE_URL}/lessons/${lesson.slug}.html): ${lesson.summary}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

/**
 * Build site.webmanifest.
 */
function buildWebManifest() {
  return `${JSON.stringify(
    {
      name: SITE_NAME,
      short_name: SITE_NAME,
      description: SITE_DESCRIPTION,
      start_url: "./",
      display: "standalone",
      background_color: "#070707",
      theme_color: "#e42430",
      icons: [
        {
          src: "./favicon.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any",
        },
      ],
    },
    null,
    2,
  )}\n`;
}

/**
 * Build all handbook pages, quiz data, SEO artifacts, and validate generated HTML.
 * @returns {Promise<void>}
 */
async function main() {
  const renderer = await createMarkdownRenderer();
  const lessons = getLessons();

  await rm(LESSONS_DIR, { recursive: true, force: true });
  await mkdir(LESSONS_DIR, { recursive: true });
  await mkdir(CONTENT_DIR, { recursive: true });

  // Bundle quiz data from content/quizzes/*.mjs into js/quiz-data.js before hashing assets
  const quizOrder = ["start-and-core.mjs", "ownership-and-effects.mjs", "testing-and-concurrency.mjs"];
  const quizTracks = [];
  for (const file of quizOrder) {
    const mod = await import(`../content/quizzes/${file}`);
    if (Array.isArray(mod.tracks)) {
      quizTracks.push(...mod.tracks);
    }
  }
  const highlightedQuizTracks = await Promise.all(
    quizTracks.map(async (track) => ({
      ...track,
      questions: await Promise.all(
        track.questions.map(async (q) => ({
          ...q,
          ...(q.code ? { codeHtml: await highlightCode(q.code, { lang: q.codeLang ?? "blood" }) } : {}),
          ...(q.learn?.snippet
            ? {
                learn: {
                  ...q.learn,
                  snippetHtml: await highlightCode(q.learn.snippet, {
                    lang: q.learn.snippetLang ?? (/^blood\s+/.test(q.learn.snippet.trim()) ? "bash" : "blood"),
                  }),
                },
              }
            : {}),
        })),
      ),
    })),
  );
  const quizDataJs = `/* Generated by scripts/build.mjs from content/quizzes/*.mjs - do not edit directly. */\nwindow.BLOOD_QUIZ_DATA = ${JSON.stringify({ tracks: highlightedQuizTracks })};\n`;
  await writeFile(join(ROOT, "js", "quiz-data.js"), quizDataJs);

  const assetVersions = {
    "css/main.css": await hashCssTree(
      join(ROOT, "css"),
      new Set(["css/modules/playground.css", "css/modules/quiz.css", "css/modules/ds.css"]),
    ),
    "css/modules/playground.css": await hashFile(join(ROOT, "css", "modules", "playground.css")),
    "css/modules/quiz.css": await hashFile(join(ROOT, "css", "modules", "quiz.css")),
    "js/main.js": await hashFile(join(ROOT, "js", "main.js")),
    "js/playground.js": await hashFile(join(ROOT, "js", "playground.js")),
    "js/quiz.js": await hashFile(join(ROOT, "js", "quiz.js")),
    "js/quiz-data.js": await hashFile(join(ROOT, "js", "quiz-data.js")),
  };

  const missing = [];
  const builtLessonSlugs = [];
  const sitemapEntries = [];

  for (const lesson of lessons) {
    const sourcePath = join(CONTENT_DIR, `${lesson.slug}.md`);
    let source;
    try {
      source = await readFile(sourcePath, "utf8");
    } catch {
      missing.push(lesson.slug);
      continue;
    }

    let rendered;
    try {
      rendered = renderer.renderMarkdown(source);
    } catch (error) {
      throw new Error(`Failed to render ${lesson.slug}.md: ${error.message}`);
    }

    const minutes = readingMinutes(source);
    const anchor = partAnchor(lesson.partId);
    const lessonNumber = lesson.index + 1;
    const totalLessons = lessons.length;
    const lessonPath = `lessons/${lesson.slug}.html`;
    const lessonUrl = `${SITE_URL}/${lessonPath}`;
    const lastmod = await lastModDate(sourcePath);
    const header = `      <!-- Start: Lesson Header -->
      <header class="article__header">
        <nav class="article__crumb" aria-label="Breadcrumb">
          <ol class="article__crumb-list">
            <li><a href="../index.html#curriculum">Curriculum</a></li>
            <li><span>${escapeHtml(lesson.partName)}</span></li>
            <li aria-current="page">Lesson ${lessonNumber} of ${totalLessons}</li>
          </ol>
        </nav>
        <h1 class="article__title">${escapeHtml(lesson.title)}</h1>
        <p class="article__lead">${escapeHtml(lesson.summary)}</p>
        <div class="article__meta">
          <span class="article__meta-item">{{icon:clock}} About ${minutes} min read</span>
          <span class="article__meta-item">{{icon:terminal}} ${BLOOD_VERSION}</span>
        </div>
      </header>
      <!-- End: Lesson Header -->`;

    const toc = renderToc(rendered.toc);
    const layoutClass = rendered.toc.length ? "lesson-layout" : "lesson-layout lesson-layout--no-toc";
    const pager = renderPager(
      lesson.prev ? { slug: lesson.prev.slug, title: lesson.prev.title } : null,
      lesson.next ? { slug: lesson.next.slug, title: lesson.next.title } : null,
    );

    const body = `${renderDrawer({ root: "../", currentSlug: lesson.slug, isLessonPage: true, activeNav: "curriculum" })}

<!-- ======================================== -->
<!-- Start: Lesson Layout                     -->
<!-- ======================================== -->
<main id="main" tabindex="-1">
  <div class="${layoutClass}">
${renderSidebar(lesson.slug)}

    <!-- Start: Lesson Article -->
    <article class="article">
${header}

      <!-- Start: Lesson Body -->
      <div class="article__body">
${rendered.html}
      </div>
      <!-- End: Lesson Body -->

      <!-- Start: Lesson Footer -->
      <footer class="article__footer">
${pager}
      </footer>
      <!-- End: Lesson Footer -->
    </article>
    <!-- End: Lesson Article -->

${toc}
  </div>
</main>
<!-- End: Lesson Layout                       -->
<!-- ======================================== -->`;

    const lessonJsonLd = [
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: lesson.title,
        description: lesson.summary,
        url: lessonUrl,
        dateModified: lastmod,
        timeRequired: `PT${minutes}M`,
        inLanguage: "en",
        isPartOf: {
          "@type": "WebSite",
          name: SITE_NAME,
          url: `${SITE_URL}/`,
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: SITE_NAME,
            item: `${SITE_URL}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: lesson.partName,
            item: `${SITE_URL}/#${anchor}`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: lesson.title,
            item: lessonUrl,
          },
        ],
      },
    ];

    const page = renderDocument({
      title: lesson.title,
      description: lesson.summary,
      root: "../",
      body,
      activeNav: "curriculum",
      assetVersions,
      canonicalPath: lessonPath,
      ogType: "article",
      jsonLd: lessonJsonLd,
    });

    const finalHtml = await replaceIcons(page);
    await writeFile(join(LESSONS_DIR, `${lesson.slug}.html`), finalHtml);
    builtLessonSlugs.push(lesson.slug);
    sitemapEntries.push({
      loc: lessonUrl,
      lastmod,
      changefreq: "monthly",
      priority: "0.8",
    });
  }

  // Home page
  const homeTemplatePath = join(ROOT, "src", "index.html");
  const homeTemplate = await readFile(homeTemplatePath, "utf8");
  const homeBody = homeTemplate.replace("{{curriculum_index}}", renderCurriculumIndex());
  const homeDrawer = renderDrawer({ root: "./", home: true });
  const homeMain = homeBody.replace("<!--DRAWER-->", homeDrawer);
  const homePage = renderDocument({
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    root: "./",
    body: homeMain,
    home: true,
    assetVersions,
    canonicalPath: "",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
    },
  });
  await writeFile(join(ROOT, "index.html"), await replaceIcons(homePage));
  sitemapEntries.unshift({
    loc: `${SITE_URL}/`,
    lastmod: await lastModDate(homeTemplatePath),
    changefreq: "weekly",
    priority: "1.0",
  });

  // Playground page
  const playgroundTemplatePath = join(ROOT, "src", "playground.html");
  const playgroundDescription = "Typecheck and evaluate Blood programs in the browser via @sigmasd/blood-wasm loaded on demand from CDN.";
  const playgroundTemplate = await readFile(playgroundTemplatePath, "utf8");
  const playgroundMain = playgroundTemplate.replace("<!--DRAWER-->", renderDrawer({ root: "./", activeNav: "playground" }));
  const playgroundPage = renderDocument({
    title: "Playground",
    description: playgroundDescription,
    root: "./",
    body: playgroundMain,
    activeNav: "playground",
    extraStyles: ["css/modules/playground.css"],
    extraScripts: ["js/playground.js"],
    assetVersions,
    canonicalPath: "playground.html",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: `${SITE_NAME} Playground`,
      url: `${SITE_URL}/playground.html`,
      description: playgroundDescription,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Any",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    },
  });
  await writeFile(join(ROOT, "playground.html"), await replaceIcons(playgroundPage));
  sitemapEntries.splice(1, 0, {
    loc: `${SITE_URL}/playground.html`,
    lastmod: await lastModDate(playgroundTemplatePath),
    changefreq: "monthly",
    priority: "0.9",
  });

  // Quiz page
  const quizTemplatePath = join(ROOT, "src", "quiz.html");
  const quizDescription = "Guided Blood language quizzes: learn the exact handbook concept first, then answer questions on syntax, ownership, effects, testing, and concurrency.";
  const quizTemplate = await readFile(quizTemplatePath, "utf8");
  const quizMain = quizTemplate.replace("<!--DRAWER-->", renderDrawer({ root: "./", activeNav: "quiz" }));
  const quizPage = renderDocument({
    title: "Language Quiz",
    description: quizDescription,
    root: "./",
    body: quizMain,
    activeNav: "quiz",
    extraStyles: ["css/modules/quiz.css"],
    extraScripts: ["js/quiz-data.js", "js/quiz.js"],
    assetVersions,
    canonicalPath: "quiz.html",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "LearningResource",
      name: `${SITE_NAME} Language Quiz`,
      url: `${SITE_URL}/quiz.html`,
      description: quizDescription,
      learningResourceType: "Quiz",
      inLanguage: "en",
      isPartOf: {
        "@type": "WebSite",
        name: SITE_NAME,
        url: `${SITE_URL}/`,
      },
    },
  });
  await writeFile(join(ROOT, "quiz.html"), await replaceIcons(quizPage));
  sitemapEntries.splice(2, 0, {
    loc: `${SITE_URL}/quiz.html`,
    lastmod: await lastModDate(quizTemplatePath),
    changefreq: "monthly",
    priority: "0.9",
  });

  // 404 page
  const notFoundBody = `${renderDrawer({ root: "/" })}

<!-- ======================================== -->
<!-- Start: Not Found                         -->
<!-- ======================================== -->
<main id="main" tabindex="-1">
  <div class="container">
    <section class="not-found" aria-labelledby="not-found-title">
      <p class="ornament__eyebrow"><span class="ornament__caliper" aria-hidden="true"><span class="ornament__caliper-bead"></span></span><span>Not found</span></p>
      <h1 class="not-found__title" id="not-found-title">This page is not in the guide.</h1>
      <p class="not-found__text">The address may have changed between Blood releases or the link may be mistyped. Start from the install lesson or browse the full curriculum.</p>
      <div class="not-found__actions">
        <a class="button button--primary" href="/index.html">Back to home {{icon:arrow-right}}</a>
      </div>
      <nav class="not-found__links" aria-label="Helpful links">
        <a href="/lessons/install-blood.html">Install Blood</a>
        <a href="/index.html#curriculum">Curriculum</a>
        <a href="/quiz.html">Quiz</a>
        <a href="/playground.html">Playground</a>
      </nav>
    </section>
  </div>
</main>
<!-- End: Not Found                           -->
<!-- ======================================== -->`;
  const notFoundPage = renderDocument({
    title: "Page not found",
    description: `The requested page was not found in the ${SITE_NAME}.`,
    root: "/",
    body: notFoundBody,
    assetVersions,
    canonicalPath: null,
    robots: "noindex, follow",
  });
  await writeFile(join(ROOT, "404.html"), await replaceIcons(notFoundPage));

  // SEO & discovery artifacts
  const builtSlugSet = new Set(builtLessonSlugs);
  await writeFile(join(ROOT, "sitemap.xml"), buildSitemapXml(sitemapEntries));
  await writeFile(join(ROOT, "robots.txt"), buildRobotsTxt());
  await writeFile(join(ROOT, "llms.txt"), buildLlmsTxt(builtSlugSet));
  await writeFile(join(ROOT, "site.webmanifest"), buildWebManifest());

  // Validation
  const errors = [];
  if (missing.length) {
    const message = `Missing lesson markdown (${missing.length}): ${missing.join(", ")}`;
    if (ALLOW_MISSING) {
      console.warn(`Warning: ${message}`);
    } else {
      errors.push(message);
    }
  }

  const htmlFiles = ["index.html", "404.html", "playground.html", "quiz.html"];

  try {
    await stat(join(ROOT, "design-system.html"));
    htmlFiles.push("design-system.html");
  } catch {
    // Optional when build:site runs without design-system.html
  }

  for (const file of await readdir(LESSONS_DIR)) {
    if (file.endsWith(".html")) {
      htmlFiles.push(posix.join("lessons", file));
    }
  }

  const existing = new Set(htmlFiles);
  const brokenLinks = [];

  for (const file of htmlFiles) {
    const html = await readFile(join(ROOT, file), "utf8");
    const markers = html.match(/\{\{[^}]+\}\}/g);

    if (markers) {
      errors.push(`${file}: unresolved markers ${[...new Set(markers)].slice(0, 3).join(", ")}`);
    }

    const forbidden = html.match(FORBIDDEN_CHARS);

    if (forbidden) {
      errors.push(`${file}: forbidden character "${forbidden[0]}"`);
    }

    for (const link of new Set(localHtmlLinks(html))) {
      const target = resolveLocalLink(file, link);

      if (!existing.has(target)) {
        brokenLinks.push(`${file} -> ${link}`);
      }
    }
  }
  if (brokenLinks.length) {
    const message = `Broken local links (${brokenLinks.length}):\n  ${brokenLinks.slice(0, 30).join("\n  ")}${brokenLinks.length > 30 ? "\n  ..." : ""}`;
    if (ALLOW_MISSING) {
      console.warn(`Warning: ${message}`);
    } else {
      errors.push(message);
    }
  }

  if (errors.length) {
    console.error("Build validation failed:");
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  }

  const quizCount = quizTracks.reduce((sum, t) => sum + t.questions.length, 0);
  console.log(
    `Built index.html, 404.html, playground.html, quiz.html (${quizTracks.length} tracks / ${quizCount} questions), ${builtLessonSlugs.length}/${lessons.length} lesson pages${missing.length ? ` (${missing.length} pending)` : ""}.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
