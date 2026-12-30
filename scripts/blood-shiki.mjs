import { createHighlighter } from "shiki";

/**
 * TextMate grammar for Blood (v0.0.27 syntax).
 */
export const bloodGrammar = {
  name: "blood",
  scopeName: "source.blood",
  fileTypes: ["blood"],
  patterns: [
    { include: "#comments" },
    { include: "#attributes" },
    { include: "#strings" },
    { include: "#chars" },
    { include: "#numbers" },
    { include: "#keywords" },
    { include: "#functions" },
    { include: "#methods" },
    { include: "#enum-variants" },
    { include: "#types" },
    { include: "#operators" },
    { include: "#punctuation" },
  ],
  repository: {
    comments: {
      patterns: [
        { name: "comment.line.double-slash.blood", match: "///?.*$" },
      ],
    },
    attributes: {
      patterns: [
        { name: "entity.other.attribute-name.blood", match: "@[A-Za-z_][A-Za-z0-9_.]*" },
      ],
    },
    strings: {
      patterns: [
        {
          name: "string.quoted.raw.blood",
          begin: "r#*\"",
          end: "\"#*",
        },
        {
          name: "string.quoted.triple.blood",
          begin: "\"\"\"",
          end: "\"\"\"",
          patterns: [{ include: "#interpolation" }],
        },
        {
          name: "string.quoted.double.blood",
          begin: "\"",
          end: "\"",
          patterns: [
            { name: "constant.character.escape.blood", match: "\\\\(?:n|r|t|0|\\\\|\"|\\$|u\\{[0-9a-fA-F]+\\})" },
            { include: "#interpolation" },
          ],
        },
      ],
    },
    interpolation: {
      patterns: [
        {
          name: "meta.interpolation.blood",
          begin: "\\$\\{",
          end: "\\}",
          patterns: [{ include: "$self" }],
        },
        {
          name: "variable.interpolation.blood",
          match: "\\$[A-Za-z_][A-Za-z0-9_]*",
        },
        { name: "constant.character.escape.blood", match: "\\$\\$" },
      ],
    },
    chars: {
      patterns: [
        { name: "string.quoted.single.blood", match: "'(?:\\\\.|[^'\\\\])'" },
      ],
    },
    numbers: {
      patterns: [
        {
          name: "constant.numeric.blood",
          match:
            "\\b(?:0x[0-9a-fA-F_]+|0b[01_]+|[0-9][0-9_]*(?:\\.[0-9_]+)?(?:e[+-]?[0-9_]+)?)(?:u8|u16|u32|u64|i8|i16|i32|i64|f32|f64)?\\b",
        },
      ],
    },
    keywords: {
      patterns: [
        {
          name: "keyword.control.blood",
          match:
            "\\b(?:if|else|match|for|in|while|loop|break|continue|return|is|try|catch|fail)\\b",
        },
        {
          name: "keyword.other.blood",
          match:
            "\\b(?:namespace|pub|priv|struct|enum|trait|impl|fn|let|type|where|linear|extern|service|layer|provide|needs|fails|from|requires|ensures|test|assert|defer|errdefer|mut|move|self|true|false|and|or|not)\\b",
        },
      ],
    },
    functions: {
      patterns: [
        {
          match: "\\b(fn)(\\s+)([a-z_][A-Za-z0-9_]*)\\b",
          captures: {
            1: { name: "keyword.other.blood" },
            3: { name: "entity.name.function.blood" },
          },
        },
        {
          match: "\\b([a-z_][A-Za-z0-9_]*)(\\s*)(?=\\()",
          captures: {
            1: { name: "entity.name.function.blood" },
          },
        },
      ],
    },
    methods: {
      patterns: [
        {
          match: "\\.([a-z_][A-Za-z0-9_]*)(?=\\s*[<(])",
          captures: {
            1: { name: "entity.name.function.blood" },
          },
        },
      ],
    },
    "enum-variants": {
      patterns: [
        {
          match: "(?:\\.|::)([A-Z][A-Za-z0-9_]*)\\b",
          captures: {
            1: { name: "constant.other.enum.blood" },
          },
        },
        {
          match: "\\b(Some|None|Ok|Err)\\b",
          name: "constant.other.enum.blood",
        },
      ],
    },
    types: {
      patterns: [
        {
          name: "support.type.builtin.blood",
          match:
            "\\b(?:u8|u16|u32|u64|i8|i16|i32|i64|f32|f64|bool|str|usize|isize|Self|Option|Result|Vec|Map|Set|Box|Shared|Bytes|Channel|Ordering|Discard)\\b",
        },
        {
          name: "entity.name.type.blood",
          match: "\\b[A-Z][A-Za-z0-9_]*\\b",
        },
      ],
    },
    operators: {
      patterns: [
        {
          name: "keyword.operator.blood",
          match: "->|=>|\\.\\.=|\\?\\.|\\?\\.|\\?\\?|==|!=|<=|>=|&&|\\|\\||\\.\\.|<<|>>|[+\\-*/%<>=!&|^~?@]",
        },
      ],
    },
    punctuation: {
      patterns: [
        {
          name: "punctuation.blood",
          match: "[{}()\\[\\],.;:]",
        },
      ],
    },
  },
};

/**
 * Light syntax theme for Shiki (paired with the site light palette).
 */
export const bloodLightTheme = {
  name: "blood-light",
  type: "light",
  colors: {
    "editor.background": "#f4f4f1",
    "editor.foreground": "#1a1a18",
  },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "#62625c", fontStyle: "italic" } },
    {
      scope: ["keyword", "storage", "keyword.control", "keyword.other"],
      settings: { foreground: "#bf121c" },
    },
    { scope: ["string", "string.quoted", "punctuation.definition.string"], settings: { foreground: "#55623a" } },
    { scope: ["constant.numeric", "constant.language", "constant.character"], settings: { foreground: "#91560f" } },
    { scope: ["constant.other.enum"], settings: { foreground: "#8a4a10" } },
    { scope: ["entity.other.attribute-name"], settings: { foreground: "#91560f" } },
    {
      scope: ["entity.name.function", "support.function", "entity.name.type", "support.type", "support.type.builtin"],
      settings: { foreground: "#1b5264" },
    },
    { scope: ["variable", "variable.other", "entity.name.variable"], settings: { foreground: "#1a1a18" } },
    { scope: ["variable.interpolation", "meta.interpolation"], settings: { foreground: "#1b5264" } },
    { scope: ["keyword.operator"], settings: { foreground: "#5d5d57" } },
    { scope: ["punctuation"], settings: { foreground: "#6f6f69" } },
    { scope: ["invalid"], settings: { foreground: "#bf121c" } },
  ],
};

/**
 * Dark syntax theme for Shiki (paired with the site dark palette).
 */
export const bloodDarkTheme = {
  name: "blood-dark",
  type: "dark",
  colors: {
    "editor.background": "#0b0b0b",
    "editor.foreground": "#e9e9e5",
  },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "#7f7f78", fontStyle: "italic" } },
    {
      scope: ["keyword", "storage", "keyword.control", "keyword.other"],
      settings: { foreground: "#ff646d" },
    },
    { scope: ["string", "string.quoted", "punctuation.definition.string"], settings: { foreground: "#b4c78e" } },
    { scope: ["constant.numeric", "constant.language", "constant.character"], settings: { foreground: "#e6b168" } },
    { scope: ["constant.other.enum"], settings: { foreground: "#e6b168" } },
    { scope: ["entity.other.attribute-name"], settings: { foreground: "#e6b168" } },
    {
      scope: ["entity.name.function", "support.function", "entity.name.type", "support.type", "support.type.builtin"],
      settings: { foreground: "#8ac8da" },
    },
    { scope: ["variable", "variable.other", "entity.name.variable"], settings: { foreground: "#e9e9e5" } },
    { scope: ["variable.interpolation", "meta.interpolation"], settings: { foreground: "#8ac8da" } },
    { scope: ["keyword.operator"], settings: { foreground: "#a5a59e" } },
    { scope: ["punctuation"], settings: { foreground: "#9b9b94" } },
    { scope: ["invalid"], settings: { foreground: "#ff646d" } },
  ],
};

let highlighterPromise;

/**
 * Create (once) the shared Shiki highlighter with Blood grammar and dual themes.
 * @returns {Promise<import("shiki").Highlighter>}
 */
export function getHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [bloodLightTheme, bloodDarkTheme],
      langs: [bloodGrammar, "bash", "json", "toml", "sql"],
    });
  }
  return highlighterPromise;
}

/**
 * Shiki transformer that removes tabindex from the generated pre element.
 */
export const stripPreTabindex = {
  /**
   * Strip tabindex when an outer scroll wrapper owns keyboard focus.
   * @param {{ properties?: Record<string, unknown> }} node
   */
  pre(node) {
    if (node.properties && "tabindex" in node.properties) {
      delete node.properties.tabindex;
    }
  },
};

/**
 * Highlight source code with Shiki using dual light/dark themes.
 * @param {string} code
 * @param {{ lang?: string, stripTabindex?: boolean }} [options]
 * @returns {Promise<string>}
 */
export async function highlightCode(code, options = {}) {
  const highlighter = await getHighlighter();
  const lang = options.lang ?? "blood";
  const transformers = options.stripTabindex ? [stripPreTabindex] : [];

  return highlighter.codeToHtml(code.trimEnd(), {
    lang,
    themes: { light: "blood-light", dark: "blood-dark" },
    defaultColor: false,
    transformers,
  });
}
