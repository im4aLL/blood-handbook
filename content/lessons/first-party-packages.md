Blood ships a large set of first-party packages in the same repository as the compiler, covering data formats, compression, databases, networking, native interfaces, text processing, graphics, math, verification, and logging. They are ordinary packages: you add one with `blood pkg add NAME`, inspect it with `blood map`, and grant it capabilities through your manifest.

This lesson maps the catalog by area, shows how to search and preview a package before editing your manifest, and walks small examples taken from package READMEs. Not every package is equally mature: entries marked `early` have had less testing and change more often, and the cryptography and TLS packages are unaudited.

## Discover packages before you add them

The catalog is built into the compiler, so discovery works offline and outside any project:

```bash title="Terminal"
blood pkg search toml
blood pkg search
blood pkg add toml --dry-run
```

`blood pkg search [QUERY...]` searches the offline catalog; omit the query to list everything. `blood pkg add NAME --dry-run` previews the exact change: it prints the dependency it would add, any `--caps`, `--allow-ffi`, or `--allow-callback` flags, and any `Grant` lines your manifest still needs, without editing files. After adding a package, `blood map --docs 'toml.*'` shows its public API, and `blood pkg info toml` reports what the lockfile and workspace know about it. Every `pkg/<name>/` folder also has a README with usage notes and limits.

Three markers matter when reading the catalog:

- `early`: less tested, with more bugs and changes expected. Do not assume it is stable.
- `workspace-only`: cannot be fetched as an external `.Blood` dependency. This applies to `jni`, `objc`, `bsqlite.cabi`, and `watch.cabi`.
- Authority: `pure` means the package needs no capabilities or FFI; a caps list such as `Clock`, `Fs`, `Net` shows what it needs; `ffi` marks a package with its own `ffi:` block; `ffi (via dep)` marks a wrapper that forwards a dependency's native service.

Some everyday tools are already in `std` and need no `pkg add`: `std.Redacted`, `std.sync.SingleFlight`, `std.tasks`, `std.tasks.SimClock` and `std.sim.SimClock`, `std.sys.Clock.{Test,Fixed}`, `std.sys.MemFs`, the `std.Log` service, `cli.Command`, `std.compress` (gzip, deflate, zstd), `std.json`, `std.url`, and `std.SecureMap`. The [packages lesson](packages-dependencies-workspaces.html) explains capabilities, grants, and lockfiles; the [standard library tour](std-tour.html) covers `std`.

## Data formats, compression, and databases

| Data format | Purpose | Needs or notes |
|---|---|---|
| `arrow` (early) | Apache Arrow arrays, record batches, compute kernels, IPC files | pure |
| `cbor` (early) | CBOR encoding and decoding | pure |
| `config` | Settings from `.env` and TOML, with secrets kept out of errors | `Env`, `Fs` |
| `csv` | CSV and TSV reading and writing | pure |
| `gguf` (early) | GGUF model headers, metadata, tensor tables | pure |
| `mermaid` | Mermaid diagrams laid out and exported as SVG | pure |
| `msgpack` (early) | MessagePack encoding and decoding | pure |
| `parquet` (early) | Reads and writes Parquet | pure |
| `pdf` | Reads, splits, merges PDFs, extracts raw text | pure |
| `proto`, `proto.gen` | Protobuf encoding, decoding, code generation | pure |
| `semver` (early) | Semantic versions and requirements | pure |
| `toml` | Parses, edits, and formats TOML, keeping comments | pure |
| `xml` | Scans XML 1.0 a chunk at a time | pure |
| `yaml` (early) | Parses and writes YAML 1.2.2 | pure |

Markdown and HTML are covered in the text table below.

| Compression and archives | Purpose | Needs or notes |
|---|---|---|
| `brotli` | Brotli codec | pure |
| `lz4` (early) | LZ4 blocks and frames | pure |
| `snappy` (early) | Snappy blocks and frames | pure |
| `tar` | tar archives (USTAR, PAX, GNU) | pure |
| `xz` (early) | XZ and LZMA2 | pure |
| `zip` | ZIP archives | pure |

Gzip, Deflate, and Zstandard are already in `std.compress`.

| Database | Purpose | Needs or notes |
|---|---|---|
| `bsqlite` | Reads and writes SQLite 3 files, plus C and Wasm bindings | `Clock`, `Fs`, `Random`, `Stdio` |
| `bsqlite.cabi` | SQLite C ABI exports | workspace-only, `ffi` |
| `kv` | Embedded key-value store | `Fs` |
| `pg` | PostgreSQL client | `Clock`, `Fs`, `Net`, `Random` |
| `redis` (early) | Redis client | `Clock`, `Fs`, `Net`, `Random` |
| `sql` | One interface for SQL databases on `bsqlite` or `pg`, with `@derive(sql.Row)` | `Clock` |
| `sql.sqlite` | `sql` wired to `bsqlite` | `Clock`, `Fs`, `Random`, `Stdio` |
| `sql.pg` | `sql` wired to `pg` | `Clock`, `Fs`, `Net`, `Random` |

The typed SQL layer is shown in the [repository README](https://github.com/anomalyco/blood), and the [JSON API capstone](capstone-json-api.html) builds a tested service with SQL persistence.

## Networking, tracing, text, and interfaces

| Networking and monitoring | Purpose | Needs or notes |
|---|---|---|
| `http` | HTTP/1.1 and HTTP/2 clients and servers, routing, OpenAPI, SSE, WebSockets | `Clock`, `Fs`, `Net`, `Process`, `Random`, `Scheduler` |
| `http.tls` | HTTPS for `http` clients | same caps; TLS is unaudited |
| `http.h3` (early) | HTTP/3 over `quic` | networking caps plus `ffi` via dep |
| `grpc` | gRPC clients and servers | `Clock`, `Fs`, `Net`, `Process`, `Random`, `Scheduler` |
| `jsonrpc` (early) | JSON-RPC 2.0 messages, clients, servers | pure |
| `mcp`, `mcp.client`, `mcp.events`, `mcp.http`, `mcp.oauth`, `mcp.process`, `mcp.skills`, `mcp.stdio`, `mcp.tasks`, `mcp.testing` (early) | MCP server, client, and extensions | pure except `mcp.http` (networking caps), `mcp.process` (`Clock`, `Process`), `mcp.stdio` (`Stdio`) |
| `quic` (early) | QUIC through ngtcp2 and OpenSSL | `Clock`, `Fs`, `Net`, `ffi` |
| `tls`, `tls.io` | TLS 1.3 and certificate checks; only `tls.io` uses sockets | `Fs`; `tls.io` adds `Net` |
| `tls.awslc` (early) | AWS-LC `tls.Tls` | `Fs`, `Random`, `ffi` |
| `jwt` (early) | Signs and verifies JSON Web Tokens | pure |
| `otel` (early) | OpenTelemetry tracing and codecs | `Clock`, `Env`, `Random` |
| `otel.grpc`, `otel.http` (early) | OTLP export; `otel.http` also provides a `std.Log` sink | `otel.grpc`: `Clock`, `Env`, `Fs`, `Net`, `Process`, `Random`, `Scheduler`; `otel.http` adds `Stdio` |
| `metrics` (early) | Prometheus counters, gauges, histograms | pure |

`http` is covered by the [JSON API capstone](capstone-json-api.html) and the [web framework capstone](capstone-web-framework.html).

| Text and markup | Purpose | Needs or notes |
|---|---|---|
| `ansi` | Finds terminal control sequences in text | pure |
| `diff` | Diffs, patches, three-way merges | `ffi` |
| `fuzzy` | Scored fuzzy matching for pickers | pure |
| `grammar` | Constrains model output to a JSON Schema, regex, or EBNF grammar | `ffi` |
| `html` (early) | Entities, escaping, sealed HTML/CSS/JS/URL types | pure |
| `md` | Markdown and GFM to HTML or terminal text | pure |
| `regex` | Regular expressions, splitters, captures, PCRE engine | pure |
| `syntax` | Fast lexer for highlighting ten languages | pure |
| `text.font` (early) | TrueType and OpenType parser | pure |
| `tree_sitter` | Runs Tree-sitter grammars with incremental edits | `Random` |

| Interface and terminal | Purpose | Needs or notes |
|---|---|---|
| `ui` | Native windows on macOS, Linux, Windows, iOS, Android, and the web | `ffi` |
| `ui.app` | Runs a desktop `ui` app | `ffi` via dep |
| `ui.desktop` | File dialogs, links, dock badges, notifications | `ffi` |
| `ui.terminal` | Terminal pane for `ui` | networking caps plus `ffi` |
| `ui.android`, `ui.web` | Android and browser hosts | `ffi` via dep; `ui.web` pure |
| `tui` | Full-screen and inline terminal apps | `Env`, `ffi` |
| `terminal` | Terminal screens, input decoding, drawing under `tui` | `Env`, `ffi` |
| `vt` | Terminal emulator without a window | pure |
| `pty` | Starts programs in a pseudo-terminal | `ffi` |
| `ui.authority`, `ui.doc`, `ui.handoff`, `ui.render_plan`, `ui.tokens` | Parts `ui` and `tui` are built from | pure |

The [native UI and terminal capstone](capstone-native-ui.html) combines `ui`, `tui`, and `terminal`.

## Graphics, math, crypto, systems, and time

| Graphics, audio, and time | Purpose | Needs or notes |
|---|---|---|
| `audio`, `audio.sfx` | Sound synthesis, scores, ready-made effects | pure |
| `color` | Color spaces, corrections, `.cube` LUTs | pure |
| `ffv1` (early) | Reads and writes FFV1 lossless video frames | pure |
| `flac` (early) | Reads and writes FLAC audio | pure |
| `gpu` | Building blocks for GPU hosts with a simulator for tests | pure |
| `image`, `image.cabi` | Decodes, resizes, encodes images; also from C and Wasm | pure; `image.cabi` uses `ffi` |
| `materials` | Twenty OpenPBR materials and procedural surfaces | pure |
| `motion` | Springs, easing curves, sequences | pure |
| `noise` | Seeded procedural noise | pure |
| `shader` | WGSL fragment shaders that also run on the CPU | pure |
| `svg` | Parses SVG and draws it on the CPU | pure |
| `time` | Time zones | `Fs` |
| `timeline` | Frame and shutter timing for video | pure |

| Collections, numbers, and crypto | Purpose | Needs or notes |
|---|---|---|
| `bitmap` (early) | Roaring bitmaps | pure |
| `blas`, `blas.cblas` (early) | Vector and matrix routines in Blood or on Accelerate/OpenBLAS | pure; `blas.cblas` uses `ffi` |
| `cache` (early) | Bounded LRU/TinyLFU caches with TTL/TTI and single-flight loading | pure |
| `decimal` (early) | Exact decimal arithmetic for money | pure |
| `graph` (early) | Graphs, traversals, shortest paths | pure |
| `kmeans` | k-means clustering | `Scheduler` |
| `math`, `math.tex` | 2D/3D vectors, matrices, quaternions; LaTeX math layout | pure |
| `pool` | Bounded pools for connections and resources | pure |
| `ratelimit` (early) | Token-bucket and GCRA rate limits | pure |
| `rational` (early) | Exact fractions | pure |
| `schedule` | Retry/repeat schedules: backoff, jitter, 5-field cron | `Clock` |
| `sketch` (early) | Bloom/cuckoo filters, HyperLogLog, Count-Min, KLL | pure |
| `trie` (early) | Radix tries and IP routing tables | pure |
| `uint` (early) | 128, 256, 512-bit unsigned integers | pure |
| `crypto`, `crypto.awslc` (early) | Swappable `Crypto` service; AWS-LC and Argon2 implementation | pure; `crypto.awslc` uses `ffi` |
| `bls`, `kzg`, `merkle`, `secp256k1` (early) | BLS12-381, KZG commitments, Merkle proofs, ECDSA recovery | pure or `ffi` |

| Systems, tools, and verification | Purpose | Needs or notes |
|---|---|---|
| `abi` | C, Metal, WGSL, HLSL headers from Blood structs | pure |
| `binfmt` | ELF, Mach-O, PE, archives, DWARF line tables | pure |
| `blood_core` | Shared types for assets, snapshots, caches | pure |
| `git`, `git.config` (early) | Reads local Git repositories; lexes config bytes | `Env`, `Fs`; `git.config` pure |
| `jni` (early, workspace-only) | Java Native Interface bindings | `ffi` |
| `objc` (workspace-only) | Objective-C interop | `ffi` |
| `lua` (early) | Sandboxed Lua 5.1 interpreter | pure |
| `log` | Where `std.Log` output goes: stderr, files, memory | `Clock`, `Env`, `Fs`, `Stdio` |
| `verify` | Property tests, model checking, linearizability, simulation | pure |
| `walk` | Walks directories following `.gitignore` | `Env`, `Fs`, `ffi` |
| `watch`, `watch.cabi` | Watches a directory tree; also from C | `Clock`, `Env`, `Fs`, `ffi`; `watch.cabi` is workspace-only |

:::trap Cryptography and TLS are unaudited

`std.crypto`, BLAKE3 in `std.hash`, and the packages `bls`, `kzg`, `merkle`, `secp256k1`, `tls`, `tls.io`, and anything built on them such as `jwt` are early pre-alpha and unaudited. `pkg/tls` implements TLS 1.3 only and does not check certificate revocation. Do not use any of them in production.

:::

## Trying a package from its README

Start with a small pure package such as `md`, which turns Markdown into HTML or terminal text with the same parser:

```blood title="From pkg/md/README.md"
let page = md.to_html("# Notes")
let html = md.to_html_with("# Notes", md.Options.commonmark())
let tasks = md.to_html_with("- [x] Ship it", md.Options.gfm())
let terminal = md.to_ansi("**Ready**", 80)
```

Add it with `blood pkg add md`; because it is pure, no capability grants are needed. Use `md.Options.plain()`, `md.Options.commonmark()`, or `md.Options.gfm()` to choose the dialect independently of the HTML or ANSI output.

For matching text without allocating a scanner per call, the `regex` README compiles a splitter once:

```blood title="From pkg/regex/README.md"
fn word_scanner() -> regex.Scanner fails { regex.Refused } {
    let word = regex.pattern("\\s+|\\p{L}+|[\\s\\S]", regex.ascii())?
    regex.scanner(word)
}
```

`blood pkg add regex` adds a pure package. Its README also covers the whole-input `Matcher`, ordered `Pike` captures, and the separate PCRE engine for backreferences and lookaround.

CSV is similarly pure and works on bytes. The following fragment from the `csv` README sits inside a function with `data` in scope and returns TSV in `out`:

```blood title="From pkg/csv/README.md"
let opts = csv.Options.rfc4180()
let cur = csv.Cursor.new(csv.bom_len(data), 1)
let rec = csv.OwnedRecord.new()
let out = std.bytes.Bytes.new()
while cur.next_record(data, opts, mut rec)? is .Some(row) {
    if row.fields >= 2 { csv.write_record(mut out, rec, csv.Options.tsv()) }
}
```

After adding any package, check your work with `blood check` and, once you write a test, `blood test`. Packages that need capabilities, FFI, or transitive grants print the exact flags and `Grant` lines during `blood pkg add`; add those grants first and rerun the command.

:::exercise Preview a JSON-RPC dependency without editing files

You want JSON-RPC messages in a service but have not decided to adopt an early package. Find the package in the offline catalog and preview the manifest change without modifying files. Then add it and list its public signatures.

:::answer Show the commands

```bash title="Terminal"
blood pkg search jsonrpc
blood pkg add jsonrpc --dry-run
blood pkg add jsonrpc
blood map --docs 'jsonrpc.*'
blood check
```

`jsonrpc` is a pure package (`caps: []`), so the dry run should not ask for `--caps`, `--allow-ffi`, or a `Grant`. It is marked `(early)` in the catalog, so review its README and tests before depending on it in a project you intend to maintain.
:::

:::
## What comes next

You have the map of first-party packages and a repeatable way to discover, preview, and inspect them. Next, learn how to move projects between compiler releases in [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html), and apply the conventions in [style, naming, and project structure](style-naming-structure.html). For a full project that uses `http` and `sql`, continue with the [JSON API capstone](capstone-json-api.html).
