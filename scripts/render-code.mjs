import { highlightCode } from "./blood-shiki.mjs";
import { escapeHtml } from "./icons.mjs";

/**
 * Render a Shiki-highlighted code block with a title bar and copy control.
 * @param {{ code: string, title?: string, lang?: string, label?: string }} options
 * @returns {Promise<string>}
 */
export async function renderCodeBlock({ code, title = "", lang = "blood", label = "" }) {
  const highlighted = await highlightCode(code, { lang, stripTabindex: true });
  const titleText = title || label || lang;
  const escapedTitle = escapeHtml(titleText);
  const langTag = lang === "blood" ? "" : ` <span class="code-block__lang">${escapeHtml(lang)}</span>`;

  return `<div class="code-block">
  <div class="code-block__bar">
    <span class="code-block__title">${escapedTitle}${langTag}</span>
    <button class="button button--icon-square code-block__copy" type="button" data-copy aria-label="Copy code: ${escapedTitle}"><span class="button__state button__state--copy">{{icon:copy}}</span><span class="button__state button__state--check">{{icon:check}}</span></button>
  </div>
  <div class="code-block__pre" tabindex="0" role="region" aria-label="Code: ${escapedTitle}">${highlighted}</div>
</div>`;
}
