import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, posix, relative } from "node:path";
import { getLessons } from "../content/curriculum.mjs";
import { createMarkdownRenderer } from "./markdown.mjs";
import { escapeHtml, replaceIcons } from "./icons.mjs";
import {
  BLOOD_VERSION,
  SITE_DESCRIPTION,
  SITE_NAME,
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
const FORBIDDEN_CHARS = /[—–→←↔⇒•…“”‘’]/;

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
 */
function localHtmlLinks(html) {
  const links = [];
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1];
    if (!href || href.startsWith("#") || /^(?:https?:|mailto:)/.test(href)) continue;
    const clean = href.split("#")[0].split("?")[0];
    if (!clean.endsWith(".html")) continue;
    links.push(clean);
  }
  return links;
}

async function main() {
  const renderer = await createMarkdownRenderer();
  const lessons = getLessons();

  await rm(LESSONS_DIR, { recursive: true, force: true });
  await mkdir(LESSONS_DIR, { recursive: true });
  await mkdir(CONTENT_DIR, { recursive: true });

  const missing = [];
  const builtLessonSlugs = [];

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
    const header = `      <!-- Start: Lesson Header -->
      <header class="article__header">
        <div class="article__crumb">
          <a href="../index.html#${anchor}">${escapeHtml(lesson.partName)}</a>
          <span aria-hidden="true">/</span>
          <span>Lesson</span>
        </div>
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

    const body = `${renderDrawer({ root: "../", currentSlug: lesson.slug, isLessonPage: true })}

<!-- ======================================== -->
<!-- Start: Lesson Layout                     -->
<!-- ======================================== -->
<main id="main">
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

    const page = renderDocument({
      title: lesson.title,
      description: lesson.summary,
      root: "../",
      body,
    });

    const finalHtml = await replaceIcons(page);
    await writeFile(join(LESSONS_DIR, `${lesson.slug}.html`), finalHtml);
    builtLessonSlugs.push(lesson.slug);
  }

  // Home page
  const homeTemplate = await readFile(join(ROOT, "src", "index.html"), "utf8");
  const homeBody = homeTemplate.replace("{{curriculum_index}}", renderCurriculumIndex());
  const homeDrawer = renderDrawer({ root: "./", home: true });
  const homeMain = homeBody.replace("<!--DRAWER-->", homeDrawer);
  const homePage = renderDocument({
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    root: "./",
    body: homeMain,
    home: true,
  });
  await writeFile(join(ROOT, "index.html"), await replaceIcons(homePage));

  // Playground page
  const playgroundTemplate = await readFile(join(ROOT, "src", "playground.html"), "utf8");
  const playgroundMain = playgroundTemplate.replace("<!--DRAWER-->", renderDrawer({ root: "./", activeNav: "playground" }));
  const playgroundPage = renderDocument({
    title: "Playground",
    description: "Typecheck and evaluate Blood programs in the browser via @sigmasd/blood-wasm loaded on demand from CDN.",
    root: "./",
    body: playgroundMain,
    activeNav: "playground",
    extraScripts: ["js/playground.js"],
  });
  await writeFile(join(ROOT, "playground.html"), await replaceIcons(playgroundPage));

  // Bundle quiz data from content/quizzes/*.mjs into js/quiz-data.js
  const quizOrder = ["start-and-core.mjs", "ownership-and-effects.mjs", "testing-and-concurrency.mjs"];
  const quizTracks = [];
  for (const file of quizOrder) {
    const mod = await import(`../content/quizzes/${file}`);
    if (Array.isArray(mod.tracks)) {
      quizTracks.push(...mod.tracks);
    }
  }
  const quizDataJs = `/* Generated by scripts/build.mjs from content/quizzes/*.mjs - do not edit directly. */\nwindow.BLOOD_QUIZ_DATA = ${JSON.stringify({ tracks: quizTracks })};\n`;
  await writeFile(join(ROOT, "js", "quiz-data.js"), quizDataJs);

  // Quiz page
  const quizTemplate = await readFile(join(ROOT, "src", "quiz.html"), "utf8");
  const quizMain = quizTemplate.replace("<!--DRAWER-->", renderDrawer({ root: "./", activeNav: "quiz" }));
  const quizPage = renderDocument({
    title: "Language Quiz",
    description: "Guided Blood language quizzes: learn the exact handbook concept first, then answer questions on syntax, ownership, effects, testing, and concurrency.",
    root: "./",
    body: quizMain,
    activeNav: "quiz",
    extraScripts: ["js/quiz-data.js", "js/quiz.js"],
  });
  await writeFile(join(ROOT, "quiz.html"), await replaceIcons(quizPage));

  // 404 page
  const notFoundBody = `${renderDrawer({ root: "./" })}

<!-- ======================================== -->
<!-- Start: Not Found                         -->
<!-- ======================================== -->
<main id="main">
  <div class="container">
    <section class="not-found" aria-labelledby="not-found-title">
      <p class="ornament__eyebrow"><span class="ornament__caliper" aria-hidden="true"><span class="ornament__caliper-bead"></span></span><span>Not found</span></p>
      <h1 class="not-found__title" id="not-found-title">This page is not in the guide.</h1>
      <p class="not-found__text">The address may have changed between Blood releases or the link may be mistyped. Start from the install lesson or browse the full curriculum.</p>
      <div class="not-found__actions">
        <a class="button button--primary" href="./index.html">Back to start {{icon:arrow-right}}</a>
        <a class="button button--outline" href="./index.html#curriculum">Browse the curriculum</a>
      </div>
    </section>
  </div>
</main>
<!-- End: Not Found                           -->
<!-- ======================================== -->`;
  const notFoundPage = renderDocument({
    title: "Page not found",
    description: `The requested page was not found in the ${SITE_NAME}.`,
    root: "./",
    body: notFoundBody,
  });
  await writeFile(join(ROOT, "404.html"), await replaceIcons(notFoundPage));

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
  for (const file of await readdir(LESSONS_DIR)) {
    if (file.endsWith(".html")) htmlFiles.push(posix.join("lessons", file));
  }
  const existing = new Set(htmlFiles);
  const brokenLinks = [];
  for (const file of htmlFiles) {
    const html = await readFile(join(ROOT, file), "utf8");
    const markers = html.match(/\{\{[^}]+\}\}/g);
    if (markers) errors.push(`${file}: unresolved markers ${[...new Set(markers)].slice(0, 3).join(", ")}`);
    const forbidden = html.match(FORBIDDEN_CHARS);
    if (forbidden) errors.push(`${file}: forbidden character "${forbidden[0]}"`);
    for (const link of new Set(localHtmlLinks(html))) {
      const target = posix.normalize(posix.join(posix.dirname(file), link));
      if (!existing.has(target)) brokenLinks.push(`${file} -> ${link}`);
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
