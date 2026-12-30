/* ==========================================================================
   Blood Handbook - Browser WASM Playground
   Lazy-loads @sigmasd/blood-wasm from jsDelivr CDN on user opt-in.
   Runs entirely inside a Web Worker; no code leaves the browser.
   ========================================================================== */

(() => {
  const WASM_VERSION = "0.0.28";
  const WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/@sigmasd/blood-wasm@${WASM_VERSION}/dist/index.js`;
  const CUSTOM_PRESET_ID = "__custom__";
  const COPY_FEEDBACK_MS = 1200;
  const DEFAULT_EDITOR_HINT = "Ctrl+Enter / Cmd+Enter - Esc then Tab to leave";
  const ESCAPED_EDITOR_HINT = "Tab will now leave the editor";

  const PRESETS = [
    {
      id: "hello-run",
      label: "Hello module",
      mode: "run",
      code: `namespace app

pub fn greet(name: str) -> str {
    "hello, \${name}"
}

pub fn main() -> str {
    greet("Blood")
}
`,
    },
    {
      id: "structs-match",
      label: "Structs, enums & match",
      mode: "run",
      code: `namespace app

pub enum Shape {
    Circle(f64)
    Rect { w: f64, h: f64 }
}

pub fn area(s: Shape) -> f64 {
    match s {
        .Circle(r) => 3.14159 * r * r
        .Rect { w, h } => w * h
    }
}

pub fn main() -> f64 {
    area(.Rect { w: 3.0, h: 4.0 })
}
`,
    },
    {
      id: "option-result",
      label: "Option & default (??)",
      mode: "run",
      code: `namespace app

pub fn safe_div(a: i64, b: i64) -> Option<i64> {
    if b == 0 {
        .None
    } else {
        .Some(a / b)
    }
}

pub fn main() -> i64 {
    let ok = safe_div(42, 6) ?? 0
    let bad = safe_div(42, 0) ?? -1
    ok + bad
}
`,
    },
    {
      id: "loop-sum",
      label: "Loop & sum (eval)",
      mode: "eval",
      code: `let nums = [1u64, 2u64, 3u64, 4u64, 5u64]
let sum = 0u64
for n in nums { sum = sum + n }
sum`,
    },
    {
      id: "ownership-error",
      label: "Ownership error (check)",
      mode: "check",
      code: `namespace app

pub fn take(move s: str) -> u64 {
    s.len
}

pub fn demo() -> u64 {
    let text = "owned"
    let a = take(move text)
    let b = take(move text)
    a + b
}
`,
    },
    {
      id: "services-memfs",
      label: "Services & MemFs (check)",
      mode: "check",
      code: `namespace app

pub fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

test "reads page size from MemFs" {
    provide { std.sys.MemFs } {
        std.sys.MemFs.write_text("page_size.txt", "50\\n")?
        assert page_size() == 50
    }
}
`,
    },
  ];

  const stopBtn = document.querySelector("[data-pg-stop]");
  const runBtn = document.querySelector("[data-pg-run]");
  const copyBtn = document.querySelector("[data-pg-copy]");
  const shareBtn = document.querySelector("[data-pg-share]");
  const clearBtn = document.querySelector("[data-pg-clear]");
  const presetSelect = document.querySelector("[data-pg-preset]");
  const modeButtons = Array.from(document.querySelectorAll("[data-pg-mode]"));
  const editor = document.querySelector("[data-pg-editor]");
  const gutterEl = document.querySelector("[data-pg-gutter]");
  const highlightEl = document.querySelector("[data-pg-highlight]");
  const highlightPre = highlightEl ? highlightEl.parentElement : null;
  const output = document.querySelector("[data-pg-output]");
  const outputWrap = document.querySelector("[data-pg-output-wrap]");
  const historyEmptyEl = document.querySelector("[data-pg-history-empty]");
  const historyEl = document.querySelector("[data-pg-history]");
  const outputFoot = document.querySelector("[data-pg-output-foot]");
  const statusEl = document.querySelector("[data-pg-status]");
  const statusText = document.querySelector("[data-pg-status-text]");
  const progressWrap = document.querySelector("[data-pg-progress]");
  const progressBar = document.querySelector("[data-pg-progress-bar]");
  const paneLabel = document.querySelector("[data-pg-pane-label]");
  const editorHint = document.querySelector("[data-pg-editor-hint]");
  const outLabel = document.querySelector("[data-pg-out-label]");
  const runLabel = document.querySelector("[data-pg-run-label]");

  if (!editor || !output || !runBtn) {
    return;
  }

  const KEYWORDS = new Set([
    "if", "else", "match", "for", "in", "while", "loop", "break", "continue", "return",
    "is", "try", "catch", "fail", "namespace", "pub", "priv", "struct", "enum", "trait",
    "impl", "fn", "let", "type", "where", "linear", "extern", "service", "layer", "provide",
    "needs", "fails", "from", "requires", "ensures", "test", "assert", "defer", "errdefer",
    "mut", "move", "self", "true", "false", "and", "or", "not",
  ]);
  const BUILTIN_TYPES = new Set([
    "u8", "u16", "u32", "u64", "i8", "i16", "i32", "i64", "f32", "f64", "bool", "str",
    "usize", "isize", "Self", "Option", "Result", "Vec", "Map", "Set", "Box", "Shared",
    "Bytes", "Channel", "Ordering", "Discard",
  ]);
  const ENUM_NAMES = new Set(["Some", "None", "Ok", "Err"]);

  const TOKEN_RE = /\/\/[^\n]*|@[A-Za-z_][A-Za-z0-9_.]*|r#*"[\s\S]*?"#*|"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|\b(?:0x[0-9a-fA-F_]+|0b[01_]+|[0-9][0-9_]*(?:\.[0-9_]+)?(?:e[+-]?[0-9_]+)?)(?:u8|u16|u32|u64|i8|i16|i32|i64|f32|f64)?\b|(?:\.|::)[A-Z][A-Za-z0-9_]*|\.[a-z_][A-Za-z0-9_]*(?=\s*[<(])|[A-Za-z_][A-Za-z0-9_]*|->|=>|\.\.=|\?\.|\?\?|==|!=|<=|>=|&&|\|\||\.\.|<<|>>|[+\-*/%<>=!&|^~?]|[{}()[\],.;:]/g;

  let blood = null;
  let busy = false;
  let hasWorkerError = false;
  let sessionToken = 0;
  let mode = "run";
  let historyEntries = [];
  let baselineCode = "";
  let hasRunOutput = false;
  let evalPlaceholderMessage = "";
  let lastLineCount = 0;
  let isTabEscaped = false;
  const buttonTimers = new WeakMap();

  /**
   * Escape raw text for safe HTML insertion.
   * @param {string} str
   * @returns {string}
   */
  function escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /**
   * Wrap highlighted token text in a typed span.
   * @param {string} cls
   * @param {string} text
   * @returns {string}
   */
  function wrapTok(cls, text) {
    return `<span class="pg__tok-${cls}">${escapeHtml(text)}</span>`;
  }

  /**
   * Highlight a Blood string literal including interpolations and escapes.
   * @param {string} str
   * @returns {string}
   */
  function highlightString(str) {
    if (str.startsWith("r")) {
      return wrapTok("string", str);
    }

    let out = "";
    const interpRe = /\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$\$|\\(?:n|r|t|0|\\|"|\$|u\{[0-9a-fA-F]+\})/g;
    let last = 0;
    let m;

    while ((m = interpRe.exec(str)) !== null) {
      if (m.index > last) {
        out += wrapTok("string", str.slice(last, m.index));
      }

      const tok = m[0];

      if (tok.startsWith("$") && tok !== "$$") {
        out += wrapTok("interp", tok);
      } else {
        out += wrapTok("number", tok);
      }

      last = m.index + tok.length;
    }

    if (last < str.length) {
      out += wrapTok("string", str.slice(last));
    }

    return out;
  }

  /**
   * Tokenize and highlight Blood source code into HTML spans.
   * @param {string} source
   * @returns {string}
   */
  function highlightBlood(source) {
    TOKEN_RE.lastIndex = 0;
    let out = "";
    let last = 0;
    let match;

    while ((match = TOKEN_RE.exec(source)) !== null) {
      if (match.index > last) {
        out += escapeHtml(source.slice(last, match.index));
      }

      const tok = match[0];
      const nextChar = source[TOKEN_RE.lastIndex] || "";

      if (tok.startsWith("//")) {
        out += wrapTok("comment", tok);
      } else if (tok.startsWith("@")) {
        out += wrapTok("attr", tok);
      } else if (tok.startsWith('"') || tok.startsWith('r"') || tok.startsWith("r#")) {
        out += highlightString(tok);
      } else if (tok.startsWith("'")) {
        out += wrapTok("string", tok);
      } else if (/^[0-9]/.test(tok)) {
        out += wrapTok("number", tok);
      } else if ((tok.startsWith(".") || tok.startsWith("::")) && /[A-Z]/.test(tok[tok.startsWith("::") ? 2 : 1])) {
        const prefix = tok.startsWith("::") ? "::" : ".";
        out += wrapTok("punct", prefix) + wrapTok("enum", tok.slice(prefix.length));
      } else if (tok.startsWith(".") && /[a-z_]/.test(tok[1])) {
        out += wrapTok("punct", ".") + wrapTok("fn", tok.slice(1));
      } else if (/^[A-Za-z_]/.test(tok)) {
        if (KEYWORDS.has(tok)) {
          out += wrapTok("keyword", tok);
        } else if (ENUM_NAMES.has(tok)) {
          out += wrapTok("enum", tok);
        } else if (BUILTIN_TYPES.has(tok) || /^[A-Z]/.test(tok)) {
          out += wrapTok("type", tok);
        } else if (nextChar === "(" || /^\s*\(/.test(source.slice(TOKEN_RE.lastIndex, TOKEN_RE.lastIndex + 8))) {
          out += wrapTok("fn", tok);
        } else {
          out += escapeHtml(tok);
        }
      } else if (/^[{}()[\],.;:]$/.test(tok)) {
        out += wrapTok("punct", tok);
      } else {
        out += wrapTok("op", tok);
      }

      last = TOKEN_RE.lastIndex;
    }

    if (last < source.length) {
      out += escapeHtml(source.slice(last));
    }

    if (source.endsWith("\n")) {
      out += "\n";
    }

    return out;
  }

  /**
   * Render syntax-highlighted overlay markup for the current editor contents.
   */
  function renderHighlight() {
    if (!highlightEl) {
      return;
    }

    highlightEl.innerHTML = highlightBlood(editor.value);
  }

  /**
   * Render synchronized line numbers in the editor gutter.
   */
  function renderLineNumbers() {
    if (!gutterEl) {
      return;
    }

    const lineCount = Math.max(1, editor.value.split("\n").length);

    if (lineCount === lastLineCount) {
      return;
    }

    lastLineCount = lineCount;
    const lines = [];

    for (let i = 1; i <= lineCount; i++) {
      lines.push(String(i));
    }

    gutterEl.textContent = `${lines.join("\n")}\n`;
  }

  /**
   * Synchronize highlight overlay and line-number gutter scroll offsets with the editor.
   */
  function syncScroll() {
    if (highlightPre) {
      highlightPre.scrollTop = editor.scrollTop;
      highlightPre.scrollLeft = editor.scrollLeft;
    }

    if (gutterEl) {
      gutterEl.scrollTop = editor.scrollTop;
    }
  }

  /**
   * Update editor visual layers and dirty-state controls after value changes.
   */
  function syncEditorSurface() {
    renderHighlight();
    renderLineNumbers();
    syncScroll();
    updateResetState();
  }

  /**
   * Set the editor Tab-escape mode and update its accessible hint text.
   * @param {boolean} escaped
   */
  function setTabEscaped(escaped) {
    if (isTabEscaped === escaped) {
      return;
    }

    isTabEscaped = escaped;

    if (editorHint) {
      editorHint.textContent = escaped ? ESCAPED_EDITOR_HINT : DEFAULT_EDITOR_HINT;
    }
  }

  /**
   * Format byte counts as whole megabytes.
   * @param {number} bytes
   * @returns {string}
   */
  function formatMb(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  }

  /**
   * Update the compiler status indicator and live status text.
   * @param {string} state
   * @param {string} text
   */
  function setStatus(state, text) {
    if (statusEl) {
      statusEl.dataset.state = state;
    }

    if (statusText) {
      statusText.textContent = text;
    }
  }

  /**
   * Update the compiler download progress bar visibility and ARIA progress value.
   * @param {boolean} visible
   * @param {number} [pct=0]
   */
  function setProgress(visible, pct = 0) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));

    if (progressWrap) {
      progressWrap.hidden = !visible;
      progressWrap.setAttribute("aria-valuenow", String(clamped));
    }

    if (progressBar) {
      progressBar.style.width = `${clamped}%`;
    }
  }

  /**
   * Return the mode-specific initial output guidance string.
   * @param {string} targetMode
   * @returns {string}
   */
  function initialOutputHint(targetMode) {
    if (targetMode === "check") {
      return "Click Check to load Blood WASM (~38 MB, cached) and typecheck.";
    }

    if (targetMode === "eval") {
      return "REPL ready. Press Eval (or Ctrl+Enter) to run snippets in a persistent session.";
    }

    return "Click Run to load Blood WASM (~38 MB, cached) and execute.";
  }

  /**
   * Return the accurate idle or ready footer label based on WASM load state.
   * @returns {string}
   */
  function defaultFootStatus() {
    return blood ? "Ready" : "Idle";
  }

  /**
   * Write text and tone to the main output console.
   * @param {string} text
   * @param {string} [tone="info"]
   * @param {string} [meta=""]
   * @param {boolean} [isRunResult=false]
   */
  function setOutput(text, tone = "info", meta = "", isRunResult = false) {
    output.textContent = text;
    output.dataset.tone = tone;

    if (isRunResult) {
      hasRunOutput = true;
    }

    if (outputFoot && meta) {
      outputFoot.textContent = meta;
    }
  }

  /**
   * Build a single REPL transcript entry DOM node.
   * @param {{ input: string, output: string, tone: string }} item
   * @returns {HTMLDivElement}
   */
  function createHistoryEntryNode(item) {
    const row = document.createElement("div");
    row.className = "pg__entry";
    row.dataset.tone = item.tone;

    const inputPre = document.createElement("pre");
    inputPre.className = "pg__entry-in";
    inputPre.textContent = item.input;

    const outPre = document.createElement("pre");
    outPre.className = "pg__entry-out";
    outPre.textContent = item.output;

    row.appendChild(inputPre);
    row.appendChild(outPre);
    return row;
  }

  /**
   * Update the non-live REPL placeholder banner visibility and text.
   * @param {string} [message]
   */
  function syncHistoryEmpty(message) {
    if (message !== undefined) {
      evalPlaceholderMessage = message;
    }

    if (!historyEmptyEl) {
      return;
    }

    const shouldShow = mode === "eval" && historyEntries.length === 0;
    historyEmptyEl.hidden = !shouldShow;

    if (shouldShow) {
      historyEmptyEl.textContent = evalPlaceholderMessage || initialOutputHint("eval");
    }
  }

  /**
   * Append a single entry to the REPL transcript without re-rendering prior entries.
   * @param {{ input: string, output: string, tone: string }} item
   */
  function appendHistoryEntry(item) {
    historyEntries.push(item);

    if (historyEmptyEl) {
      historyEmptyEl.hidden = true;
    }

    if (historyEl) {
      historyEl.appendChild(createHistoryEntryNode(item));
    }

    if (outputWrap) {
      outputWrap.scrollTop = outputWrap.scrollHeight;
    }
  }

  /**
   * Clear all REPL transcript entries and reset the non-live placeholder.
   * @param {string} [placeholder=""]
   */
  function clearHistory(placeholder = "") {
    historyEntries = [];

    if (historyEl) {
      historyEl.innerHTML = "";
    }

    syncHistoryEmpty(placeholder);
  }

  /**
   * Toggle between standard output view and REPL transcript view.
   */
  function syncOutputView() {
    const isEval = mode === "eval";
    output.hidden = isEval;

    if (historyEl) {
      historyEl.hidden = !isEval;
    }

    syncHistoryEmpty();

    if (outLabel) {
      outLabel.textContent = isEval ? "REPL Transcript" : "Output";
    }
  }

  /**
   * Switch the active execution mode and update toolbar and pane labels.
   * @param {string} nextMode
   */
  function setMode(nextMode) {
    mode = nextMode === "check" || nextMode === "eval" ? nextMode : "run";

    modeButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.pgMode === mode ? "true" : "false");
    });

    if (paneLabel) {
      if (mode === "run") {
        paneLabel.textContent = "src/main.blood";
      } else if (mode === "check") {
        paneLabel.textContent = "src/main.blood (blood check)";
      } else {
        paneLabel.textContent = "REPL input";
      }
    }

    if (runLabel) {
      if (mode === "run") {
        runLabel.textContent = "Run";
      } else if (mode === "check") {
        runLabel.textContent = "Check";
      } else {
        runLabel.textContent = "Eval";
      }
    }

    if (!hasRunOutput && !busy && mode !== "eval") {
      setOutput(initialOutputHint(mode), "info", defaultFootStatus());
    }

    syncOutputView();
  }

  /**
   * Check whether the editor text differs from the active baseline snippet.
   * @returns {boolean}
   */
  function isEditorDirty() {
    return editor.value !== baselineCode;
  }

  /**
   * Synchronize the Reset button enabled state with editor dirtiness and worker state.
   */
  function updateResetState() {
    if (!stopBtn) {
      return;
    }

    const canReset = Boolean(blood) || busy || hasWorkerError || isEditorDirty() || historyEntries.length > 0;
    stopBtn.disabled = !canReset;
  }

  /**
   * Synchronize Run and Reset button disabled states.
   */
  function syncControls() {
    updateResetState();
    runBtn.disabled = busy;
  }

  /**
   * Ensure or remove the synthetic "Custom snippet" preset option.
   * @param {boolean} shouldShow
   */
  function setCustomPresetOption(shouldShow) {
    if (!presetSelect) {
      return;
    }

    let customOpt = presetSelect.querySelector(`option[value="${CUSTOM_PRESET_ID}"]`);

    if (shouldShow) {
      if (!customOpt) {
        customOpt = document.createElement("option");
        customOpt.value = CUSTOM_PRESET_ID;
        customOpt.textContent = "Custom snippet";
        presetSelect.insertBefore(customOpt, presetSelect.firstChild);
      }

      presetSelect.value = CUSTOM_PRESET_ID;
      return;
    }

    if (customOpt) {
      customOpt.remove();
    }
  }

  /**
   * Populate the example preset dropdown from PRESETS.
   */
  function populatePresets() {
    if (!presetSelect) {
      return;
    }

    PRESETS.forEach((preset) => {
      const opt = document.createElement("option");
      opt.value = preset.id;
      opt.textContent = preset.label;
      presetSelect.appendChild(opt);
    });
  }

  /**
   * Decode a URL-safe base64 string into UTF-8 text.
   * @param {string} str
   * @returns {string | null}
   */
  function decodeBase64Url(str) {
    try {
      const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);

      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }

      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }

  /**
   * Encode a UTF-8 string into URL-safe base64 without padding.
   * @param {string} str
   * @returns {string}
   */
  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";

    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }

    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /**
   * Initialize editor code, mode, and preset selection from query/hash parameters.
   */
  function applyInitialParams() {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    const requestedMode = params.get("mode") || hashParams.get("mode");
    const exampleId = params.get("example") || hashParams.get("example");
    const encodedCode = hashParams.get("code") || params.get("code");

    if (encodedCode) {
      const decoded = decodeBase64Url(encodedCode);

      if (decoded !== null) {
        editor.value = decoded;
        baselineCode = decoded;

        const matchedPreset = PRESETS.find((p) => p.code === decoded);

        if (matchedPreset && presetSelect) {
          setCustomPresetOption(false);
          presetSelect.value = matchedPreset.id;
        } else {
          setCustomPresetOption(true);
        }

        setMode(requestedMode || (matchedPreset ? matchedPreset.mode : "run"));
        return;
      }
    }

    const preset = PRESETS.find((p) => p.id === exampleId) || PRESETS[0];
    editor.value = preset.code;
    baselineCode = preset.code;
    setCustomPresetOption(false);

    if (presetSelect) {
      presetSelect.value = preset.id;
    }

    setMode(requestedMode || preset.mode);
  }

  /**
   * Copy text to the clipboard using Clipboard API with execCommand fallback.
   * @param {string} text
   * @returns {Promise<boolean>}
   */
  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        /* fall through to execCommand fallback */
      }
    }

    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();

    let copied = false;

    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      temp.remove();
    }

    return copied;
  }

  /**
   * Briefly flash a temporary status label on a button without getting stuck on rapid clicks.
   * @param {HTMLButtonElement} btn
   * @param {string} baseLabel
   * @param {string} tempLabel
   */
  function flashButtonLabel(btn, baseLabel, tempLabel) {
    const prevTimer = buttonTimers.get(btn);

    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
    }

    btn.textContent = tempLabel;
    const timerId = setTimeout(() => {
      btn.textContent = baseLabel;
      buttonTimers.delete(btn);
    }, COPY_FEEDBACK_MS);

    buttonTimers.set(btn, timerId);
  }

  /**
   * Split a Blood module body into top-level declaration chunks while ignoring namespace headers.
   * @param {string} source
   * @returns {string[]}
   */
  function splitTopLevelItems(source) {
    const stripped = source.replace(/^\s*namespace\s+[A-Za-z_][A-Za-z0-9_.]*\s*(?:\r?\n|$)/gm, "");
    const items = [];
    let i = 0;
    const len = stripped.length;

    /**
     * Advance cursor past whitespace and line comments.
     */
    function skipWsAndComments() {
      while (i < len) {
        if (/\s/.test(stripped[i])) {
          i++;
        } else if (stripped[i] === "/" && stripped[i + 1] === "/") {
          while (i < len && stripped[i] !== "\n") {
            i++;
          }
        } else {
          break;
        }
      }
    }

    /**
     * Advance cursor past a quoted string or char literal.
     */
    function advanceString() {
      const quote = stripped[i];
      i++;

      while (i < len) {
        if (stripped[i] === "\\") {
          i += 2;
          continue;
        }

        if (stripped[i] === quote) {
          i++;
          break;
        }

        i++;
      }
    }

    while (i < len) {
      skipWsAndComments();

      if (i >= len) {
        break;
      }

      const start = i;
      let depth = 0;
      let sawBrace = false;

      while (i < len) {
        const ch = stripped[i];
        const next = stripped[i + 1];

        if (ch === "/" && next === "/") {
          while (i < len && stripped[i] !== "\n") {
            i++;
          }

          continue;
        }

        if (ch === '"' || ch === "'") {
          advanceString();
          continue;
        }

        if (ch === "{" || ch === "(" || ch === "[") {
          depth++;

          if (ch === "{") {
            sawBrace = true;
          }

          i++;
          continue;
        }

        if (ch === "}" || ch === ")" || ch === "]") {
          depth = Math.max(0, depth - 1);
          i++;

          if (sawBrace && depth === 0 && ch === "}") {
            break;
          }

          continue;
        }

        if (ch === "\n" && depth === 0 && !sawBrace) {
          const line = stripped.slice(start, i).trim();

          if (line && !line.startsWith("@")) {
            i++;
            break;
          }
        }

        i++;
      }

      const chunk = stripped.slice(start, i).trim();

      if (chunk) {
        items.push(chunk);
      }
    }

    return items;
  }

  /**
   * Format a blood-wasm evaluation reply for display.
   * @param {{ printed?: string, text?: string, type_name?: string, names?: string[], kind?: string }} reply
   * @returns {string}
   */
  function formatReply(reply) {
    const parts = [];

    if (reply.printed) {
      parts.push(reply.printed.trimEnd());
    }

    if (reply.text) {
      parts.push(reply.type_name ? `${reply.text} : ${reply.type_name}` : reply.text);
    }

    if (reply.names && reply.names.length && reply.kind === "defined" && !reply.text) {
      parts.push(`Defined: ${reply.names.join(", ")}`);
    }

    return parts.join("\n");
  }

  /**
   * Download and initialize the Blood WASM compiler worker on demand.
   * @returns {Promise<object | null>}
   */
  async function loadCompiler() {
    if (blood || busy) {
      return blood;
    }

    const token = sessionToken;
    busy = true;
    hasWorkerError = false;
    syncControls();
    setStatus("loading", `Downloading ${WASM_VERSION}...`);
    const downloadMsg = `Downloading @sigmasd/blood-wasm@${WASM_VERSION} (~38 MB, cached by browser)...`;

    if (mode === "eval") {
      syncHistoryEmpty(downloadMsg);

      if (outputFoot) {
        outputFoot.textContent = "Loading...";
      }
    } else {
      setOutput(downloadMsg, "info", "Loading...");
    }

    setProgress(true, 2);

    try {
      const mod = await import(WASM_CDN_URL);

      if (token !== sessionToken) {
        return null;
      }

      const instance = await mod.start({
        onProgress: ({ loaded, total }) => {
          if (token !== sessionToken) {
            return;
          }

          const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
          setProgress(true, pct);
          setStatus("loading", `Downloading ${pct}% (${formatMb(loaded)})`);
        },
      });

      if (token !== sessionToken) {
        try {
          instance?.close?.();
        } catch {
          /* ignore worker close errors */
        }

        return null;
      }

      blood = instance;
      setProgress(false, 0);
      setStatus("ready", `Ready ${mod.BLOOD || WASM_VERSION}`);
      syncHistoryEmpty("");
      return blood;
    } catch (error) {
      if (token !== sessionToken) {
        return null;
      }

      setProgress(false, 0);
      blood = null;
      hasWorkerError = true;
      const msg = error instanceof Error ? error.message : String(error);
      const errText = `Could not load @sigmasd/blood-wasm@${WASM_VERSION} from jsDelivr CDN.\n\n${msg}`;
      setStatus("error", "Load failed");

      if (mode === "eval") {
        appendHistoryEntry({ input: "load compiler", output: errText, tone: "error" });

        if (outputFoot) {
          outputFoot.textContent = "Load failed";
        }
      } else {
        setOutput(errText, "error", "Load failed", true);
      }

      return null;
    } finally {
      if (token === sessionToken) {
        busy = false;
        syncControls();
      }
    }
  }

  /**
   * Reset the editor to its baseline snippet and tear down any active WASM worker.
   */
  function resetPlayground() {
    sessionToken += 1;
    const hadCodeChanges = isEditorDirty();
    const hadWorker = Boolean(blood) || busy || hasWorkerError;

    if (hadCodeChanges) {
      editor.value = baselineCode;
      editor.scrollTop = 0;
      editor.scrollLeft = 0;
      renderHighlight();
      renderLineNumbers();
      syncScroll();
    }

    if (blood) {
      try {
        blood.close();
      } catch {
        /* ignore worker close errors */
      }

      blood = null;
    }

    busy = false;
    hasWorkerError = false;
    hasRunOutput = false;
    setProgress(false, 0);
    setStatus("idle", `Idle (WASM ${WASM_VERSION})`);

    const resetMessage = hadCodeChanges && !hadWorker
      ? `Code reset to baseline. ${initialOutputHint(mode)}`
      : `Session reset. ${initialOutputHint(mode)}`;

    if (mode === "eval") {
      clearHistory(resetMessage);

      if (outputFoot) {
        outputFoot.textContent = "Idle";
      }
    } else {
      clearHistory();
      setOutput(resetMessage, "info", "Idle");
    }

    syncControls();
  }

  /**
   * Clear prior REPL definitions so module runs do not leak state across executions.
   */
  async function resetReplSession() {
    if (!blood) {
      return;
    }

    try {
      if (typeof blood.reset === "function") {
        await blood.reset();
      } else {
        await blood.evaluate(":reset");
      }
    } catch {
      /* ignore if session is already clean */
    }
  }

  /**
   * Typecheck and execute a Blood module or standalone snippet in Run mode.
   * @param {string} code
   * @param {number} startMs
   * @param {number} token
   */
  async function runModuleOrSnippet(code, startMs, token) {
    const isModule = /^\s*namespace\s+/m.test(code);
    const hasMain = /(?:^|\n)\s*(?:pub\s+)?fn\s+main\s*\(/.test(code);

    if (isModule) {
      const report = await blood.check({ "src/main.blood": code });

      if (token !== sessionToken) {
        return;
      }

      if (!report.ok) {
        const elapsed = Math.round(performance.now() - startMs);
        setOutput(
          report.text || "check failed",
          "error",
          `${report.diagnostics?.length ?? 1} diagnostic(s) | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`,
          true,
        );
        return;
      }
    }

    await resetReplSession();

    if (token !== sessionToken) {
      return;
    }

    if (!isModule && !hasMain) {
      const reply = await blood.evaluate(code);

      if (token !== sessionToken) {
        return;
      }

      const elapsed = Math.round(performance.now() - startMs);
      const tone = reply.kind === "error" || reply.kind === "failed" ? "error" : "ok";
      setOutput(
        formatReply(reply) || `(kind: ${reply.kind})`,
        tone,
        `${reply.kind} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`,
        true,
      );
      return;
    }

    const items = splitTopLevelItems(code)
      .filter((item) => !/^test\s+["']/.test(item))
      .map((item) => item.replace(/^(\s*(?:pub\s+)?fn\s+)main(\s*\()/, "$1__pg_main$2"));
    const printedParts = [];
    let lastError = null;

    for (const item of items) {
      const reply = await blood.evaluate(item);

      if (token !== sessionToken) {
        return;
      }

      if (reply.printed) {
        printedParts.push(reply.printed.trimEnd());
      }

      if (reply.kind === "error" || reply.kind === "failed") {
        lastError = reply.text || "evaluation failed";
        break;
      }
    }

    if (lastError) {
      const elapsed = Math.round(performance.now() - startMs);
      const lines = [...printedParts, lastError].filter(Boolean);
      setOutput(lines.join("\n"), "error", `error | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`, true);
      return;
    }

    if (hasMain) {
      const mainReply = await blood.evaluate("__pg_main()");

      if (token !== sessionToken) {
        return;
      }

      if (mainReply.printed) {
        printedParts.push(mainReply.printed.trimEnd());
      }

      const elapsed = Math.round(performance.now() - startMs);
      const tone = mainReply.kind === "error" || mainReply.kind === "failed" ? "error" : "ok";
      const valLine = mainReply.text
        ? mainReply.type_name
          ? `${mainReply.text} : ${mainReply.type_name}`
          : mainReply.text
        : "";
      const out = [...printedParts, valLine].filter(Boolean).join("\n") || "(ok)";
      setOutput(out, tone, `${mainReply.kind} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`, true);
      return;
    }

    const elapsed = Math.round(performance.now() - startMs);
    const out = printedParts.join("\n") || "ok: check passed (no main() to execute)";
    setOutput(out, "ok", `ok | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`, true);
  }

  /**
   * Execute the current editor code according to the selected mode.
   */
  async function execute() {
    if (busy) {
      return;
    }

    const code = editor.value;

    if (!code.trim()) {
      if (mode === "eval") {
        if (historyEntries.length === 0) {
          syncHistoryEmpty("Write a Blood expression first.");
        }

        if (outputFoot) {
          outputFoot.textContent = "Empty";
        }
      } else {
        setOutput("Write some Blood code first.", "info", "Empty", true);
      }

      return;
    }

    const token = sessionToken;

    if (!blood) {
      const started = await loadCompiler();

      if (!started || token !== sessionToken || !blood) {
        return;
      }
    }

    busy = true;
    hasWorkerError = false;
    syncControls();
    const startMs = performance.now();
    setStatus("loading", mode === "check" ? "Checking..." : "Running...");

    try {
      if (mode === "check") {
        const report = await blood.check({ "src/main.blood": code });

        if (token !== sessionToken) {
          return;
        }

        const elapsed = Math.round(performance.now() - startMs);
        setOutput(
          report.text || (report.ok ? "ok: check" : "check failed"),
          report.ok ? "ok" : "error",
          `${report.ok ? "ok" : `${report.diagnostics?.length ?? 1} diagnostic(s)`} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`,
          true,
        );
      } else if (mode === "run") {
        await runModuleOrSnippet(code, startMs, token);

        if (token !== sessionToken) {
          return;
        }
      } else {
        const reply = await blood.evaluate(code);

        if (token !== sessionToken) {
          return;
        }

        const elapsed = Math.round(performance.now() - startMs);
        const tone = reply.kind === "error" || reply.kind === "failed" ? "error" : "ok";
        let text = formatReply(reply) || `(kind: ${reply.kind})`;

        if (reply.kind === "error" && /^\s*namespace\s+/m.test(code)) {
          text += "\nHint: switch to Run or Check mode for files with a `namespace` header.";
        }

        appendHistoryEntry({ input: code.trim(), output: text, tone });

        if (outputFoot) {
          outputFoot.textContent = `${reply.kind} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`;
        }
      }

      setStatus("ready", `Ready ${WASM_VERSION}`);
    } catch (error) {
      if (token !== sessionToken) {
        return;
      }

      try {
        blood?.close();
      } catch {
        /* ignore worker close errors */
      }

      blood = null;
      hasWorkerError = true;
      const msg = error instanceof Error ? error.message : String(error);
      setStatus("error", "Worker crashed - click Run to restart or Reset to clear.");

      if (mode === "eval") {
        appendHistoryEntry({ input: code.trim(), output: `Execution failed: ${msg}`, tone: "error" });

        if (outputFoot) {
          outputFoot.textContent = "Worker error";
        }
      } else {
        setOutput(
          `Execution failed: ${msg}\n\nWorker crashed - click Run to restart or Reset to clear.`,
          "error",
          "Worker error",
          true,
        );
      }
    } finally {
      if (token === sessionToken) {
        busy = false;
        syncControls();
      }
    }
  }

  /**
   * Insert 4-space indentation or outdent the current line in the code editor.
   * @param {boolean} isOutdent
   */
  function handleEditorIndent(isOutdent) {
    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    if (!isOutdent) {
      editor.value = `${editor.value.slice(0, start)}    ${editor.value.slice(end)}`;
      editor.selectionStart = editor.selectionEnd = start + 4;
      syncEditorSurface();
      return;
    }

    const lineStart = start === 0 ? 0 : editor.value.lastIndexOf("\n", start - 1) + 1;
    const linePrefix = editor.value.slice(lineStart, lineStart + 4);
    const match = linePrefix.match(/^ {1,4}/);

    if (!match) {
      return;
    }

    const removeCount = match[0].length;
    editor.value = `${editor.value.slice(0, lineStart)}${editor.value.slice(lineStart + removeCount)}`;
    editor.selectionStart = Math.max(lineStart, start - removeCount);
    editor.selectionEnd = Math.max(lineStart, end - removeCount);
    syncEditorSurface();
  }

  /* Event wiring */
  if (stopBtn) {
    stopBtn.addEventListener("click", resetPlayground);
  }

  runBtn.addEventListener("click", () => {
    void execute();
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.pgMode));
  });

  if (presetSelect) {
    presetSelect.addEventListener("change", () => {
      const preset = PRESETS.find((p) => p.id === presetSelect.value);

      if (!preset) {
        return;
      }

      setCustomPresetOption(false);
      editor.value = preset.code;
      baselineCode = preset.code;
      editor.scrollTop = 0;
      editor.scrollLeft = 0;
      hasRunOutput = false;
      syncEditorSurface();
      setMode(preset.mode);

      if (mode === "eval") {
        syncHistoryEmpty("");

        if (outputFoot && historyEntries.length === 0) {
          outputFoot.textContent = defaultFootStatus();
        }
      } else {
        const hint = blood ? `Loaded "${preset.label}".` : `Loaded "${preset.label}". ${initialOutputHint(preset.mode)}`;
        setOutput(hint, "info", defaultFootStatus());
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (mode === "eval") {
        clearHistory();

        if (outputFoot) {
          outputFoot.textContent = "Cleared";
        }

        updateResetState();
      } else {
        setOutput("", "info", "Cleared", true);
      }
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const copied = await copyText(editor.value);
      flashButtonLabel(copyBtn, "Copy", copied ? "Copied" : "Copy failed");
    });
  }

  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      const hash = `mode=${encodeURIComponent(mode)}&code=${encodeBase64Url(editor.value)}`;
      const url = `${window.location.origin}${window.location.pathname}#${hash}`;
      window.history.replaceState(null, "", `#${hash}`);
      const copied = await copyText(url);

      if (copied) {
        flashButtonLabel(shareBtn, "Share", "Copied");
      } else {
        flashButtonLabel(shareBtn, "Share", "URL updated");

        if (mode === "eval") {
          appendHistoryEntry({ input: "share", output: url, tone: "info" });

          if (outputFoot) {
            outputFoot.textContent = "URL updated";
          }

          updateResetState();
        } else {
          setOutput(url, "info", "URL updated", true);
        }
      }
    });
  }

  editor.addEventListener("input", syncEditorSurface);
  editor.addEventListener("paste", () => {
    requestAnimationFrame(syncEditorSurface);
  });
  editor.addEventListener("scroll", syncScroll);
  editor.addEventListener("blur", () => setTabEscaped(false));
  editor.addEventListener("focus", () => setTabEscaped(false));

  editor.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void execute();
      return;
    }

    if (event.key === "Escape") {
      setTabEscaped(true);
      return;
    }

    if (event.key === "Tab") {
      if (isTabEscaped) {
        setTabEscaped(false);
        return;
      }

      event.preventDefault();
      handleEditorIndent(event.shiftKey);
      return;
    }

    if (event.key !== "Shift" && event.key !== "Control" && event.key !== "Alt" && event.key !== "Meta") {
      setTabEscaped(false);
    }
  });

  populatePresets();
  applyInitialParams();
  renderHighlight();
  renderLineNumbers();
  syncScroll();
  setStatus("idle", `Idle (WASM ${WASM_VERSION})`);
  syncControls();
})();
