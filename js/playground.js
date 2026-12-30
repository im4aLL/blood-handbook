/* ==========================================================================
   Blood Handbook - Browser WASM Playground
   Lazy-loads @sigmasd/blood-wasm from jsDelivr CDN on user opt-in.
   Runs entirely inside a Web Worker; no code leaves the browser.
   ========================================================================== */

(() => {
  const WASM_VERSION = "0.0.25";
  const WASM_CDN_URL = `https://cdn.jsdelivr.net/npm/@sigmasd/blood-wasm@${WASM_VERSION}/dist/index.js`;

  const PRESETS = [
    {
      id: "hello-check",
      label: "Hello module (check)",
      mode: "check",
      code: `namespace app

pub fn greet(name: str) -> str {
    "hello, ${name}"
}

pub fn main() -> str {
    greet("Blood")
}

test "greets" {
    assert greet("world") == "hello, world"
}
`,
    },
    {
      id: "structs-match",
      label: "Structs, enums & match (check)",
      mode: "check",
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

test "areas" {
    assert area(.Rect { w: 3.0, h: 4.0 }) == 12.0
}
`,
    },
    {
      id: "option-result",
      label: "Option, Result & ?? (check)",
      mode: "check",
      code: `namespace app

pub fn parse_port(raw: str) -> u64 {
    std.num.parse_u64(raw.trim()) ?? 8080
}

pub fn safe_div(a: i64, b: i64) -> Option<i64> {
    if b == 0 {
        .None
    } else {
        .Some(a / b)
    }
}

test "defaults port" {
    assert parse_port("42") == 42
    assert parse_port("bad") == 8080
}
`,
    },
    {
      id: "ownership-error",
      label: "Ownership error demo (check)",
      mode: "check",
      code: `namespace app

pub fn take(move s: str) -> u64 {
    s.len
}

pub fn demo() -> u64 {
    let text = "owned".to_owned()
    let a = take(move text)
    // Intentionally use text after move to inspect the diagnostic:
    let b = take(move text)
    a + b
}
`,
    },
    {
      id: "services-memfs",
      label: "Services: needs & provide (check)",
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
    {
      id: "repl-expr",
      label: "Quick expression (eval)",
      mode: "eval",
      code: `let nums = [1u64, 2u64, 3u64, 4u64, 5u64]
let sum = 0u64
for n in nums { sum = sum + n }
sum`,
    },
    {
      id: "repl-fn",
      label: "Define & call function (eval)",
      mode: "eval",
      code: `fn double(n: u64) -> u64 { n * 2 }`,
    },
  ];

  const loadBtn = document.querySelector("[data-pg-load]");
  const stopBtn = document.querySelector("[data-pg-stop]");
  const runBtn = document.querySelector("[data-pg-run]");
  const copyBtn = document.querySelector("[data-pg-copy]");
  const shareBtn = document.querySelector("[data-pg-share]");
  const clearBtn = document.querySelector("[data-pg-clear]");
  const presetSelect = document.querySelector("[data-pg-preset]");
  const modeButtons = Array.from(document.querySelectorAll("[data-pg-mode]"));
  const editor = document.querySelector("[data-pg-editor]");
  const highlightEl = document.querySelector("[data-pg-highlight]");
  const highlightPre = highlightEl ? highlightEl.parentElement : null;
  const output = document.querySelector("[data-pg-output]");
  const outputFoot = document.querySelector("[data-pg-output-foot]");
  const statusEl = document.querySelector("[data-pg-status]");
  const statusText = document.querySelector("[data-pg-status-text]");
  const progressWrap = document.querySelector("[data-pg-progress]");
  const progressBar = document.querySelector("[data-pg-progress-bar]");
  const paneLabel = document.querySelector("[data-pg-pane-label]");
  const runLabel = document.querySelector("[data-pg-run-label]");

  if (!editor || !output || !loadBtn || !runBtn) return;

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

  function escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function wrapTok(cls, text) {
    return `<span class="pg__tok-${cls}">${escapeHtml(text)}</span>`;
  }

  function highlightString(str) {
    if (str.startsWith("r")) return wrapTok("string", str);
    let out = "";
    const interpRe = /\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$\$|\\(?:n|r|t|0|\\|"|\$|u\{[0-9a-fA-F]+\})/g;
    let last = 0;
    let m;
    while ((m = interpRe.exec(str)) !== null) {
      if (m.index > last) out += wrapTok("string", str.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith("$") && tok !== "$$") out += wrapTok("interp", tok);
      else out += wrapTok("number", tok);
      last = m.index + tok.length;
    }
    if (last < str.length) out += wrapTok("string", str.slice(last));
    return out;
  }

  function highlightBlood(source) {
    TOKEN_RE.lastIndex = 0;
    let out = "";
    let last = 0;
    let match;
    while ((match = TOKEN_RE.exec(source)) !== null) {
      if (match.index > last) out += escapeHtml(source.slice(last, match.index));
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
        if (KEYWORDS.has(tok)) out += wrapTok("keyword", tok);
        else if (ENUM_NAMES.has(tok)) out += wrapTok("enum", tok);
        else if (BUILTIN_TYPES.has(tok) || /^[A-Z]/.test(tok)) out += wrapTok("type", tok);
        else if (nextChar === "(" || /^\s*\(/.test(source.slice(TOKEN_RE.lastIndex, TOKEN_RE.lastIndex + 8))) out += wrapTok("fn", tok);
        else out += escapeHtml(tok);
      } else if (/^[{}()[\],.;:]$/.test(tok)) {
        out += wrapTok("punct", tok);
      } else {
        out += wrapTok("op", tok);
      }
      last = TOKEN_RE.lastIndex;
    }
    if (last < source.length) out += escapeHtml(source.slice(last));
    // Trailing newline ensures the final empty line keeps the same scroll height as textarea.
    if (source.endsWith("\n")) out += "\n";
    return out;
  }

  function renderHighlight() {
    if (!highlightEl) return;
    highlightEl.innerHTML = highlightBlood(editor.value);
  }

  function syncScroll() {
    if (!highlightPre) return;
    highlightPre.scrollTop = editor.scrollTop;
    highlightPre.scrollLeft = editor.scrollLeft;
  }

  let blood = null;
  let busy = false;
  let mode = "check";

  function formatMb(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function setStatus(state, text) {
    if (statusEl) statusEl.dataset.state = state;
    if (statusText) statusText.textContent = text;
  }

  function setOutput(text, tone = "info", meta = "") {
    output.textContent = text;
    output.dataset.tone = tone;
    if (outputFoot && meta) outputFoot.textContent = meta;
  }

  function setMode(nextMode) {
    mode = nextMode === "eval" ? "eval" : "check";
    modeButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.pgMode === mode ? "true" : "false");
    });
    if (paneLabel) {
      paneLabel.textContent = mode === "check" ? "src/main.blood (blood check)" : "REPL input (evaluate)";
    }
    if (runLabel) {
      runLabel.textContent = mode === "check" ? "Check" : "Run";
    }
  }

  function syncControls() {
    const ready = Boolean(blood);
    loadBtn.disabled = busy || ready;
    loadBtn.textContent = ready ? `Loaded (${WASM_VERSION})` : `Load compiler (~39 MB)`;
    if (stopBtn) stopBtn.disabled = !ready && !busy;
    runBtn.disabled = busy;
  }

  function populatePresets() {
    if (!presetSelect) return;
    PRESETS.forEach((preset) => {
      const opt = document.createElement("option");
      opt.value = preset.id;
      opt.textContent = preset.label;
      presetSelect.appendChild(opt);
    });
  }

  function decodeBase64Url(str) {
    try {
      const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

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
        setMode(requestedMode || "check");
        return;
      }
    }

    const preset = PRESETS.find((p) => p.id === exampleId) || PRESETS[0];
    editor.value = preset.code;
    setMode(requestedMode || preset.mode);
    if (presetSelect) presetSelect.value = preset.id;
  }

  async function loadCompiler() {
    if (blood || busy) return blood;
    busy = true;
    syncControls();
    setStatus("loading", `Downloading Blood ${WASM_VERSION} from CDN...`);
    setOutput(
      `Downloading @sigmasd/blood-wasm@${WASM_VERSION} (~39 MB) from jsDelivr...\nYour browser will cache the compiler files after the first visit.`,
      "info",
      "Loading compiler worker...",
    );
    if (progressWrap) progressWrap.hidden = false;
    if (progressBar) progressBar.style.width = "2%";

    try {
      const mod = await import(WASM_CDN_URL);
      blood = await mod.start({
        onProgress: ({ loaded, total }) => {
          const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
          if (progressBar) progressBar.style.width = `${pct}%`;
          setStatus("loading", `Downloading ${pct}% (${formatMb(loaded)} / ${formatMb(total)})`);
        },
      });
      if (progressWrap) progressWrap.hidden = true;
      setStatus("ready", `Ready - Blood ${mod.BLOOD || WASM_VERSION} (${formatMb(blood.memory)} heap)`);
      setOutput(
        `Blood ${mod.BLOOD || WASM_VERSION} compiler loaded in a Web Worker.\nClick "${mode === "check" ? "Check" : "Run"}" or press Ctrl+Enter / Cmd+Enter.`,
        "ok",
        `Heap: ${formatMb(blood.memory)} | Pure/interpreted sandbox (no network)`,
      );
      return blood;
    } catch (error) {
      if (progressWrap) progressWrap.hidden = true;
      blood = null;
      const msg = error instanceof Error ? error.message : String(error);
      setStatus("error", "Failed to load compiler");
      setOutput(
        `Could not load @sigmasd/blood-wasm@${WASM_VERSION} from jsDelivr CDN.\n\nDetails: ${msg}\n\nCheck your connection or try disabling blockers for cdn.jsdelivr.net.`,
        "error",
        "Load failed",
      );
      return null;
    } finally {
      busy = false;
      syncControls();
    }
  }

  function stopCompiler() {
    if (blood) {
      try {
        blood.close();
      } catch {
        /* ignore */
      }
      blood = null;
    }
    busy = false;
    if (progressWrap) progressWrap.hidden = true;
    setStatus("idle", "Compiler stopped (memory freed)");
    setOutput("Compiler worker terminated and session cleared. Click Load compiler or Run to start fresh.", "info", "Idle");
    syncControls();
  }

  async function execute() {
    if (busy) return;
    if (!blood) {
      const started = await loadCompiler();
      if (!started) return;
    }

    const code = editor.value;
    if (!code.trim()) {
      setOutput("Write some Blood code first.", "info", "Empty input");
      return;
    }

    busy = true;
    syncControls();
    const startMs = performance.now();
    setStatus("loading", mode === "check" ? "Checking..." : "Evaluating...");

    try {
      if (mode === "check") {
        const report = await blood.check({ "src/main.blood": code });
        const elapsed = Math.round(performance.now() - startMs);
        const text = report.text || (report.ok ? "ok: check" : "check failed");
        setOutput(
          text,
          report.ok ? "ok" : "error",
          `${report.ok ? "ok" : `${report.diagnostics?.length ?? 1} diagnostic(s)`} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`,
        );
      } else {
        const reply = await blood.evaluate(code);
        const elapsed = Math.round(performance.now() - startMs);
        const parts = [];
        if (reply.printed) parts.push(reply.printed.trimEnd());
        if (reply.text) {
          parts.push(reply.type_name ? `${reply.text} : ${reply.type_name}` : reply.text);
        }
        if (reply.names && reply.names.length && reply.kind === "defined") {
          parts.push(`Defined: ${reply.names.join(", ")}`);
        }
        if (reply.kind === "error" && /^\s*namespace\s+/m.test(code)) {
          parts.push("\nHint: Eval (REPL) mode runs single expressions or definitions without a `namespace` header.\nSwitch to Check mode to typecheck a full module, or remove the `namespace` line.");
        }
        const tone = reply.kind === "error" || reply.kind === "failed" ? "error" : "ok";
        setOutput(
          parts.join("\n") || `(kind: ${reply.kind})`,
          tone,
          `${reply.kind} | ${elapsed} ms | Heap: ${formatMb(blood.memory)}`,
        );
      }
      setStatus("ready", `Ready - Blood ${WASM_VERSION} (${formatMb(blood.memory)} heap)`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setStatus("error", "Compiler stopped or errored");
      setOutput(
        `Execution failed: ${msg}\n\nClick Stop / Reset to start a fresh compiler worker.`,
        "error",
        "Worker error",
      );
      blood = null;
    } finally {
      busy = false;
      syncControls();
    }
  }

  /* Event wiring */
  loadBtn.addEventListener("click", () => {
    void loadCompiler();
  });

  if (stopBtn) {
    stopBtn.addEventListener("click", stopCompiler);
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
      if (!preset) return;
      editor.value = preset.code;
      renderHighlight();
      setMode(preset.mode);
      setOutput(`Loaded preset "${preset.label}". Click ${preset.mode === "check" ? "Check" : "Run"}.`, "info", "Preset loaded");
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      setOutput("", "info", "Cleared");
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(editor.value);
        const old = copyBtn.textContent;
        copyBtn.textContent = "Copied";
        setTimeout(() => {
          copyBtn.textContent = old;
        }, 1200);
      } catch {
        /* ignore */
      }
    });
  }

  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      const hash = `mode=${encodeURIComponent(mode)}&code=${encodeBase64Url(editor.value)}`;
      const url = `${window.location.origin}${window.location.pathname}#${hash}`;
      window.history.replaceState(null, "", `#${hash}`);
      try {
        await navigator.clipboard.writeText(url);
        const old = shareBtn.textContent;
        shareBtn.textContent = "Link copied";
        setTimeout(() => {
          shareBtn.textContent = old;
        }, 1400);
      } catch {
        setOutput(`Share URL updated in address bar:\n${url}`, "info", "Ready to share");
      }
    });
  }

  editor.addEventListener("input", () => {
    renderHighlight();
    syncScroll();
  });
  editor.addEventListener("scroll", syncScroll);

  editor.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void execute();
      return;
    }
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.value = `${editor.value.slice(0, start)}    ${editor.value.slice(end)}`;
      editor.selectionStart = editor.selectionEnd = start + 4;
      renderHighlight();
      syncScroll();
    }
  });

  populatePresets();
  applyInitialParams();
  renderHighlight();
  setStatus("idle", "Idle - compiler not loaded yet");
  syncControls();
})();
