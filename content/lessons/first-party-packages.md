Blood ships first-party packages covering data formats, compression, databases, networking, text, UI, graphics, math, and verification. Add them with `blood pkg add NAME`.

## Discover packages offline

```bash title="Terminal"
blood pkg search toml
blood pkg add toml --dry-run
blood map --docs 'toml.*'
blood pkg info toml
```

- `early`: less tested, API may change.
- `workspace-only`: cannot be fetched externally (`jni`, `objc`, `bsqlite.cabi`, `watch.cabi`).
- Authority: `pure` (no caps/FFI), caps list (`Clock`, `Fs`, `Net`), `ffi` (own `ffi:` block), or `ffi (via dep)`.
- Already in `std` (no `pkg add`): `std.Redacted`, `std.sync.SingleFlight`, `std.tasks`, `std.tasks.SimClock`, `std.sim.SimClock`, `std.sys.Clock.{Test,Fixed}`, `std.sys.MemFs`, `std.Log`, `cli.Command`, `std.compress` (gzip, deflate, zstd), `std.json`, `std.url`, `std.SecureMap`.

## Trying a package

```blood title="pkg/md"
let page = md.to_html("# Notes")
let html = md.to_html_with("# Notes", md.Options.commonmark())
let tasks = md.to_html_with("- [x] Ship it", md.Options.gfm())
let terminal = md.to_ansi("**Ready**", 80)
```

```blood title="pkg/regex"
fn word_scanner() -> regex.Scanner fails { regex.Refused } {
    let word = regex.pattern("\\s+|\\p{L}+|[\\s\\S]", regex.ascii())?
    regex.scanner(word)
}
```

```blood title="pkg/csv"
let opts = csv.Options.rfc4180()
let cur = csv.Cursor.new(csv.bom_len(data), 1)
let rec = csv.OwnedRecord.new()
let out = std.bytes.Bytes.new()
while cur.next_record(data, opts, mut rec)? is .Some(row) {
    if row.fields >= 2 { csv.write_record(mut out, rec, csv.Options.tsv()) }
}
```

All three above are pure (`caps: []`). Run `blood check` and `blood test` after adding a package.

## Data formats, compression, and databases

| Data format | Purpose | Notes |
|---|---|---|
| `arrow` (early) | Arrow arrays, batches, compute kernels, IPC | pure |
| `cbor` (early) | CBOR codec | pure |
| `config` | `.env` and TOML settings (redacts secrets) | `Env`, `Fs` |
| `csv` | CSV and TSV reader/writer | pure |
| `gguf` (early) | GGUF model headers, metadata, tensors | pure |
| `mermaid` | Mermaid diagram layout to SVG | pure |
| `msgpack` (early) | MessagePack codec | pure |
| `parquet` (early) | Parquet reader/writer | pure |
| `pdf` | Read, split, merge PDFs, extract text | pure |
| `proto`, `proto.gen` | Protobuf codec and codegen | pure |
| `semver` (early) | Semantic versions and requirements | pure |
| `toml` | Parse, edit, format TOML (keeps comments) | pure |
| `xml` | Streaming XML 1.0 scanner | pure |
| `yaml` (early) | YAML 1.2.2 reader/writer | pure |

| Compression / archive | Purpose | Notes |
|---|---|---|
| `brotli`, `tar`, `zip` | Brotli, tar (USTAR/PAX/GNU), ZIP | pure |
| `lz4`, `snappy`, `xz` (early) | LZ4, Snappy, XZ/LZMA2 | pure |

| Database | Purpose | Notes |
|---|---|---|
| `bsqlite` | SQLite 3 files + C/Wasm bindings | `Clock`, `Fs`, `Random`, `Stdio` |
| `bsqlite.cabi` | SQLite C ABI exports | workspace-only, `ffi` |
| `kv` | Embedded key-value store | `Fs` |
| `pg` / `redis` (early) | PostgreSQL / Redis clients | `Clock`, `Fs`, `Net`, `Random` |
| `sql` / `sql.sqlite` / `sql.pg` | Unified SQL (`@derive(sql.Row)`) | `Clock` (+ backend caps) |

## Networking, text, and UI

| Networking / observability | Purpose | Notes |
|---|---|---|
| `http`, `http.tls`, `http.h3` (early) | HTTP/1.1, HTTP/2, HTTPS, HTTP/3, SSE, WS | `Clock`, `Fs`, `Net`, `Process`, `Random`, `Scheduler` |
| `grpc` | gRPC clients and servers | same networking caps |
| `jsonrpc` (early) | JSON-RPC 2.0 | pure |
| `mcp*` (early) | MCP server, client, extensions | pure except `mcp.http`, `mcp.process`, `mcp.stdio` |
| `quic` (early) | QUIC (ngtcp2 + OpenSSL) | `Clock`, `Fs`, `Net`, `ffi` |
| `tls`, `tls.io`, `tls.awslc` (early) | TLS 1.3 (unaudited) | `Fs` (+ `Net` / `Random`+`ffi`) |
| `jwt` (early) | JWT signing/verification (unaudited) | pure |
| `otel*`, `metrics` (early) | OpenTelemetry, Prometheus | `otel`: `Clock`, `Env`, `Random`; `metrics`: pure |

| Text / markup | Purpose | Notes |
|---|---|---|
| `ansi`, `fuzzy`, `md`, `regex`, `syntax` | ANSI, fuzzy search, Markdown, regex/PCRE, lexing | pure |
| `html`, `text.font` (early) | Sealed HTML/CSS/JS/URL; TTF/OTF parser | pure |
| `diff`, `grammar` | Diffs/merges; schema/regex/EBNF constraints | `ffi` |
| `tree_sitter` | Incremental Tree-sitter grammars | `Random` |

| UI / terminal | Purpose | Notes |
|---|---|---|
| `ui`, `ui.app`, `ui.desktop`, `ui.terminal`, `ui.android` | Native desktop/mobile windows | `ffi` / `ffi via dep` |
| `ui.web`, `ui.authority`, `ui.doc`, `ui.handoff`, `ui.render_plan`, `ui.tokens` | Web host and headless UI core | pure |
| `tui`, `terminal`, `pty` | Terminal apps and PTYs | `ffi` (`Env` for `tui`/`terminal`) |
| `vt` | Headless terminal emulator | pure |

## Graphics, math, crypto, and systems

| Graphics / audio / time | Purpose | Notes |
|---|---|---|
| `audio`, `audio.sfx`, `color`, `gpu`, `image`, `materials`, `motion`, `noise`, `shader`, `svg`, `timeline` | Synthesis, color, GPU sim, images, shaders, SVG | pure (`image.cabi` uses `ffi`) |
| `ffv1`, `flac` (early) | Lossless video/audio | pure |
| `time` | Time zones | `Fs` |

| Math / collections / crypto | Purpose | Notes |
|---|---|---|
| `bitmap`, `cache`, `decimal`, `graph`, `ratelimit`, `rational`, `sketch`, `trie`, `uint` (early) | Roaring, LRU/TinyLFU, decimal, graphs, rate limits, sketches, tries, bigints | pure |
| `blas`, `blas.cblas` (early) | Vector/matrix routines | pure / `ffi` |
| `kmeans`, `math`, `math.tex`, `pool`, `schedule` | Clustering, 2D/3D math, pooling, cron/backoff | `kmeans`: `Scheduler`; `schedule`: `Clock` |
| `crypto`, `crypto.awslc` (early) | Swappable `Crypto` service | pure / `ffi` |
| `bls`, `kzg`, `merkle`, `secp256k1` (early) | Pairing/KZG/Merkle/ECDSA (unaudited) | pure or `ffi` |

| Systems / verification | Purpose | Notes |
|---|---|---|
| `abi`, `binfmt`, `blood_core`, `lua` (early), `verify` | Headers, ELF/Mach-O/PE, shared types, Lua 5.1, verification | pure |
| `git`, `git.config` (early) | Local Git reader / config lexer | `Env`, `Fs` (`git.config` pure) |
| `jni` (early), `objc` | Java / Objective-C interop | workspace-only, `ffi` |
| `log` | `std.Log` sinks | `Clock`, `Env`, `Fs`, `Stdio` |
| `walk`, `watch` (`watch.cabi` workspace-only) | `.gitignore` dir walk / file watching | `Fs`, `Env`, `ffi` (+ `Clock` for `watch`) |

:::trap Cryptography and TLS are unaudited
`std.crypto`, BLAKE3 in `std.hash`, `bls`, `kzg`, `merkle`, `secp256k1`, `tls`, `tls.io`, and `jwt` are unaudited pre-alpha code. `pkg/tls` is TLS 1.3 only without revocation checking; do not use them in production.
:::

:::exercise Preview a JSON-RPC dependency without editing files
Search for `jsonrpc`, preview the manifest change with `--dry-run`, add it, list its public API, and check the project.

:::answer Show the commands
```bash title="Terminal"
blood pkg search jsonrpc
blood pkg add jsonrpc --dry-run
blood pkg add jsonrpc
blood map --docs 'jsonrpc.*'
blood check
```
`jsonrpc` is pure (`caps: []`) and marked `(early)`.
:::
:::

## What comes next

Continue with [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html), [style, naming, and project structure](style-naming-structure.html), or the [JSON API capstone](capstone-json-api.html).
