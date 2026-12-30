import MarkdownIt from "markdown-it";
import { getHighlighter, stripPreTabindex } from "./blood-shiki.mjs";
import { escapeHtml } from "./icons.mjs";

const SHIKI_LANGS = new Set(["blood", "bash", "sh", "shell", "json", "toml", "sql"]);
const LANGUAGE_ALIASES = { sh: "bash", shell: "bash" };
const DEFAULT_TITLES = {
  blood: "Blood",
  bash: "Terminal",
  sh: "Terminal",
  shell: "Terminal",
  json: "JSON",
  toml: "TOML",
  sql: "SQL",
  text: "Text",
  plaintext: "Text",
};

const CALLOUTS = {
  note: { variant: "note", icon: "info-circle", defaultTitle: "Note" },
  tip: { variant: "tip", icon: "check-circle", defaultTitle: "Prefer this" },
  warn: { variant: "warn", icon: "warning-triangle", defaultTitle: "Warning" },
  trap: { variant: "trap", icon: "warning-triangle", defaultTitle: "Trap" },
};

/**
 * Parse a code fence info string like `blood title="src/app.blood"`.
 * @param {string} info
 */
function parseFenceInfo(info) {
  const trimmed = (info || "").trim();
  if (!trimmed) return { lang: "text", title: "" };
  const match = trimmed.match(/^([^\s]+)(?:\s+([\s\S]*))?$/);
  const lang = (match?.[1] || "text").toLowerCase();
  const rest = match?.[2] || "";
  const titleMatch = rest.match(/title=(?:"([^"]*)"|'([^']*)'|(\S+))/);
  const title = titleMatch ? titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? "" : "";
  return { lang, title };
}

/**
 * Render a highlighted code block markup string.
 * @param {import("shiki").Highlighter} highlighter
 * @param {string} code
 * @param {{ lang: string, title?: string }} options
 * @returns {string}
 */
export function renderFence(highlighter, code, { lang, title = "" }) {
  const cleanLang = lang.toLowerCase();
  const label = title || DEFAULT_TITLES[cleanLang] || cleanLang.toUpperCase() || "Code";
  const escapedLabel = escapeHtml(label);
  const langTag = title && cleanLang !== "blood" ? ` <span class="code-block__lang">${escapeHtml(cleanLang)}</span>` : "";

  let body;

  if (SHIKI_LANGS.has(cleanLang)) {
    const shikiLang = LANGUAGE_ALIASES[cleanLang] ?? cleanLang;
    body = highlighter.codeToHtml(code, {
      lang: shikiLang,
      themes: { light: "blood-light", dark: "blood-dark" },
      defaultColor: false,
      transformers: [stripPreTabindex],
    });
  } else {
    body = `<pre class="shiki"><code>${escapeHtml(code)}</code></pre>`;
  }

  return `<div class="code-block">
  <div class="code-block__bar">
    <span class="code-block__title">${escapedLabel}${langTag}</span>
    <button class="button button--icon-square code-block__copy" type="button" data-copy aria-label="Copy code: ${escapedLabel}"><span class="button__state button__state--copy">{{icon:copy}}</span><span class="button__state button__state--check">{{icon:check}}</span></button>
  </div>
  <div class="code-block__pre" tabindex="0" role="region" aria-label="Code: ${escapedLabel}">${body}</div>
</div>`;
}

/**
 * Turn heading text into a URL-safe anchor slug.
 * @param {string} text
 */
function slugify(text) {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-") || "section"
  );
}

/**
 * Detect an opening code fence line.
 * @param {string} line
 */
function fenceOpen(line) {
  const match = line.match(/^\s*(`{3,}|~{3,})/);
  if (!match) return null;
  return { char: match[1][0], len: match[1].length };
}

/**
 * Detect whether a line closes the active code fence.
 * @param {string} line
 * @param {{ char: string, len: number }} fence
 */
function fenceClose(line, fence) {
  const match = line.match(/^\s*(`{3,}|~{3,})\s*$/);
  return Boolean(match && match[1][0] === fence.char && match[1].length >= fence.len);
}

/**
 * Parse a `:::name Title` opening line.
 * @param {string} line
 */
function directiveOpen(line) {
  const match = line.match(/^\s*:::([a-zA-Z][a-zA-Z-]*)(?:\s+(.*))?$/);
  if (!match) return null;
  return { name: match[1].toLowerCase(), title: (match[2] || "").trim() };
}

const DIRECTIVE_CLOSE = /^\s*:::\s*$/;

/**
 * Create a markdown renderer bound to the shared Shiki highlighter.
 * Supports :::note / :::tip / :::trap / :::exercise / :::answer containers.
 * @returns {Promise<{ renderMarkdown: (source: string) => { html: string, toc: Array<{ id: string, title: string }> } }>}
 */
export async function createMarkdownRenderer() {
  const highlighter = await getHighlighter();
  const md = new MarkdownIt({ html: true, linkify: false, typographer: false, breaks: false });

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const { lang, title } = parseFenceInfo(token.info);
    const code = token.content.replace(/\n$/, "");
    return renderFence(highlighter, code, { lang, title });
  };

  md.renderer.rules.table_open = () =>
    '<div class="table"><div class="table__scroll" tabindex="0" role="region" aria-label="Scrollable table"><table class="table__el">\n';
  md.renderer.rules.table_close = () => "</table></div></div>\n";

  md.renderer.rules.th_open = (tokens, idx, options, _env, self) => {
    tokens[idx].attrSet("scope", "col");
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const href = tokens[idx].attrGet("href") || "";
    if (/^https?:\/\//.test(href)) {
      tokens[idx].attrSet("target", "_blank");
      tokens[idx].attrSet("rel", "noreferrer");
    }
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const inline = tokens[idx + 1];
    const text = inline
      ? inline.children
          .filter((child) => child.type === "text" || child.type === "code_inline")
          .map((child) => child.content)
          .join("")
      : "";
    const counts = env.slugCounts || (env.slugCounts = new Map());
    const base = slugify(text) || `${token.tag}-section`;
    let slug = base;
    let suffix = 1;
    while (counts.has(slug)) {
      suffix += 1;
      slug = `${base}-${suffix}`;
    }
    counts.set(slug, 1);
    token.attrSet("id", slug);
    if (env.collectToc && token.tag === "h2") {
      env.toc.push({ id: slug, title: text });
    }
    return self.renderToken(tokens, idx, options);
  };

  /**
   * Render markdown with nested directive containers.
   * @param {string} source
   * @returns {{ html: string, toc: Array<{ id: string, title: string }> }}
   */
  function renderMarkdown(source) {
    const placeholders = new Map();
    let uid = 0;
    const normalize = (text) => text.replace(/\r\n?/g, "\n");

    function resolve(html) {
      let output = html;
      for (const [key, value] of placeholders) {
        if (output.includes(key)) output = output.split(key).join(value);
      }
      return output;
    }

    function process(src) {
      const lines = src.split("\n");
      const out = [];
      let i = 0;
      let fence = null;

      while (i < lines.length) {
        const line = lines[i];

        if (fence) {
          out.push(line);
          if (fenceClose(line, fence)) fence = null;
          i += 1;
          continue;
        }

        const openedFence = fenceOpen(line);
        if (openedFence) {
          fence = openedFence;
          out.push(line);
          i += 1;
          continue;
        }

        const open = directiveOpen(line);
        if (open) {
          let depth = 1;
          let j = i + 1;
          let innerFence = null;
          for (; j < lines.length; j += 1) {
            const innerLine = lines[j];
            if (innerFence) {
              if (fenceClose(innerLine, innerFence)) innerFence = null;
              continue;
            }
            const nestedFence = fenceOpen(innerLine);
            if (nestedFence) {
              innerFence = nestedFence;
              continue;
            }
            if (directiveOpen(innerLine)) {
              depth += 1;
              continue;
            }
            if (DIRECTIVE_CLOSE.test(innerLine)) {
              depth -= 1;
              if (depth === 0) break;
            }
          }
          if (depth !== 0) {
            throw new Error(`Unclosed directive :::${open.name} (line ${i + 1})`);
          }
          const innerSource = lines.slice(i + 1, j).join("\n");
          const innerHtml = renderInner(innerSource);
          const key = `<!--BLOOD_DIRECTIVE_${uid}-->`;
          uid += 1;
          placeholders.set(key, renderDirective(open, innerHtml));
          out.push("", key, "");
          i = j + 1;
          continue;
        }

        if (DIRECTIVE_CLOSE.test(line)) {
          throw new Error(`Unexpected ::: closing marker on line ${i + 1}`);
        }

        out.push(line);
        i += 1;
      }

      return out.join("\n");
    }

    function renderInner(innerSource) {
      const processed = process(innerSource);
      const env = { collectToc: false, toc: [], slugCounts: new Map() };
      const html = md.render(processed, env);
      return resolve(html);
    }

    function renderDirective(open, innerHtml) {
      if (open.name in CALLOUTS) {
        const info = CALLOUTS[open.name];
        const title = open.title || info.defaultTitle;
        return `<div class="callout callout--${info.variant}">
  <span class="callout__rule" aria-hidden="true"></span>
  <div>
    <span class="callout__label">{{icon:${info.icon}}} ${escapeHtml(title)}</span>
    ${innerHtml}
  </div>
</div>`;
      }
      if (open.name === "exercise") {
        const title = open.title ? `<h3 class="exercise__title">${escapeHtml(open.title)}</h3>` : "";
        return `<div class="exercise">
  <span class="exercise__label">{{icon:flask}} Try it</span>
  ${title}
  ${innerHtml}
</div>`;
      }
      if (open.name === "answer") {
        return `<details class="exercise__details">
  <summary class="exercise__summary">{{icon:plus}} ${escapeHtml(open.title || "Show solution")}</summary>
  <div class="exercise__answer">${innerHtml}</div>
</details>`;
      }
      throw new Error(`Unknown directive :::${open.name}`);
    }

    const normalized = normalize(source);
    const processed = process(normalized);
    const env = { collectToc: true, toc: [], slugCounts: new Map() };
    let html = md.render(processed, env);
    html = resolve(html);
    return { html, toc: env.toc };
  }

  return { renderMarkdown };
}
