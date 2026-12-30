The single `blood` binary covers scaffolding, checking, linting, testing, building, querying, profiling, packages, caches, toolchains, LSP, offline guides, and source rewrites.

## The 18 verbs

Run `blood --help` for everyday verbs, `blood --help-all` for all synopses, or `blood <verb> -h` for flags.

| Verb | Common form | Purpose |
|---|---|---|
| `new` | `blood new [PATH] [--name PKG] [--lib \| --workspace]` | Scaffold package, library, or workspace |
| `load` | `blood load [--stage-only] DIR` | Stage and check a package/workspace root |
| `check` | `blood check [PATH \| SYM...]` | Typecheck and ownership-check |
| `lint` | `blood lint [--fix [--dry-run]] [--dead [--entry NAME]...]` | Soundness, style, and dead-code lints |
| `test` | `blood test [TARGET...] [-k TEXT]... [flags]` | Build and run tests, fuzz, replay, trace |
| `run` | `blood run [--dev \| --release] [ENTRY \| FILE.blood] [-- ARGS...]` | Build and execute entry or script |
| `build` | `blood build [ENTRY] [-o OUT] [--dev \| --release] [flags]` | Compile exe, dylib, cdylib, staticlib, or IR |
| `show` | `blood show [--sig [--docs] \| --docs \| --callers \| --expanded] SYM...` | Inspect source, signature, callers, derives |
| `map` | `blood map [PATH \| GLOB...] [--sig] [--docs] [--deps] [--outline]` | Workspace tree, outlines, deps, index |
| `bench` | `blood bench [-k SUBSTR] [--samples N] [--compare REF]` | Time `pub fn bench_*` functions |
| `profile` | `blood profile [ENTRY \| TARGET...] [flags]` | Runtime and compiler perf diagnosis |
| `pkg` | `blood pkg add\|remove\|update\|lock\|fetch\|why\|info\|search` | Dependencies, lockfiles, offline catalog |
| `cache` | `blood cache prune [--max-gb N] [--dry-run]` | Trim rebuildable cache/store entries |
| `toolchain` | `blood toolchain install\|list\|default\|use <ver>` | Manage compiler versions and pins |
| `update` | `blood update [--check] [--offline]` | Check for or install latest compiler |
| `lsp` | `blood lsp [--stdio]` | Read-only LSP over stdin/stdout |
| `guide` | `blood guide [topic \| list]` | Offline reference cards (`std`, topics) |
| `rewrite` | `blood rewrite (--to VER \| --pass NAME \| RULES.blood) [--apply]` | Preview or apply source migrations |

- **Global flags:** `--db DIR`, `--store-branch NAME` (not `test`), `--json`, `--format=tty|compact|json`, `--color WHEN`, `--no-color`, `--frozen`, `--read-only-store`, `--all-errors`, `--self-profile`.
- `run` and `lsp` reject `--json`. Piped/CI/agent stdout defaults to compact format.

## The everyday loop

```bash title="Terminal"
blood check                            # ok: check (exit 1 on errors, 2 outside project)
blood lint --fix --dry-run             # preview autofixes; drop --dry-run to apply
blood lint --dead --entry app.main     # find unreachable definitions
blood test -k double                   # run matching tests
blood run -- arg1 arg2                 # dev build + run with args
blood build hello.main -o ./hello-bin  # release build
```

```blood title="demo.blood"
fn double(n: u64) -> u64 {
    let out = n * 2
    dbg(out)   // prints file:line + value to stderr; returns out; stripped in release
    out
}

test "doubles a number" {
    assert double(21) == 42
}
```

- `check`, `test`, `lint`, and `build` auto-sync disk edits into the store; `blood load .` binds upfront (`--stage-only` skips checking). Pass a package/workspace root, not a member folder.
- `blood lint` exits `0` (clean/advice), `1` (warnings/dead/refusals), or `2` (config/usage error). Optional config: `blood-lint.json`.
- `blood build` flags: `--opt 0|1|2|3|s|z`, `--lto off|thin|full`, `--pgo off|generate[=DIR]|use=PATH`, `--asan`/`--tsan`/`--ubsan`, `--symbols`, `--emit exe|dylib|cdylib|staticlib|ir`, `--emit-header PATH`, `--rt-prefix NAME`, `--state-type TYPE`, `--target TRIPLE`, `--wasm-stack-size BYTES`, `--offline`.

### Common `blood test` flags

| Flag | Purpose |
|---|---|
| `TARGET...` | Files, packages, or symbol (sibling tests + 1-hop callers; `--all-reaching` widens) |
| `-k TEXT`, `--exact`, `--list` | Filter by name, exact match (with `-k`), or list only |
| `--tag A,B`, `--skip-tag A` | Include or exclude tags |
| `-x`, `--fail-fast`, `--show-output`, `--update` | Stop on first failure, show stdout/stderr, update `expect` snapshots |
| `--dev`, `--release`, `--guard[=underflow]` | `-O0` (default) or `-O3`; overflow guards |
| `--asan`, `--tsan`, `--ubsan` | Enable one sanitizer |
| `--seed N`, `--seeds N\|START:COUNT`, `--fuzz N\|Ns`, `--replay TOKEN` | Generated inputs, fuzzing, replay |
| `--engine vm\|native`, `--trace TEST\|TOKEN`, `--timeout SEC\|TEST=SEC` | Execution engine, trace, timeouts |
| `--slowest N`, `--last`, `--failed` | Slowest tests, last report, rerun failures |

Summary prints `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, `refused` (plus `cached`). No matching tests exits `2`.

### Store and read-only runs

- Store/cache live outside your repo at `~/.cache/blood` (`$XDG_CACHE_HOME/blood`; `%LOCALAPPDATA%\blood\cache` on Windows). Override with `BLOOD_CACHE_DIR` or `--db DIR` / `BLOOD_DB`.
- `--read-only-store` disables disk sync and refuses changed files (run `blood check` first if it asks for an accepted head).
- `--frozen` means locked + offline + cached (ideal for CI).

## Query and offline docs

```bash title="Terminal"
blood show --sig hello.greet                  # one-line header
blood show --docs std.text.join               # header + /// docs
blood show --callers --kind calls hello.greet # find uses (--all widens)
blood show --expanded std.Malformed           # @derive output
blood map --sig 'std.text.*'                  # public index (--all adds private)
blood map --outline .                         # definitions; --deps for module graph
blood guide std                               # offline std card (also: blood guide list)
```

- `show` modes (`--sig`/`--docs`, `--callers`, `--expanded`) are mutually exclusive; `--kind` takes `calls|types|traits|impls|all`.
- `map` accepts symbol globs, paths, or `pkg/**/*.blood`, plus `--in DIR`, `--kind fn|type|trait|impl|test`, `--names`, `--hotspots`, `--smells`.
- `guide` topics include `language`, `ownership`, `effects`, `bytes`, `packages`, `concurrency`, `testing`, `ui`, `perf`, `ffi`, `style`, `naming`, `traps`, and `upgrading`.

## Measure, package, and maintain

```blood title="bench_demo.blood"
pub fn bench_sum(mut b: std.perf.Bencher) -> u64 {
    let acc: u64 = 0
    while b.step() { acc = acc.wrapping_add(1) }
    acc
}
```

- **`blood bench`:** runs `pub fn bench_*(mut b: std.perf.Bencher) -> u64` (no `needs`, `fails`, `requires`, or generics). Flags: `-k`, `--samples`, `--warmup-ms`, `--min-ms`, `--hw`, `--save`, `--compare`, `--sums TSV`, `--twin`.
- **`blood profile ENTRY`:** `--lines`, `--callers SUBSTR`, `--alloc`, `--heap-live`, `--static`, `--prove`, `--fn SUBSTR --asm`, `--save`, `--compare`, `--against CMD`, `--no-checksum`. See [performance](performance-bench-profiling.html).
- **`blood pkg`:** `search [QUERY...]` (offline), `add NAME [--dry-run]`, `add github:owner/repo@v1.0.0`, `remove`, `update`, `lock`, `fetch`, `why NAME`, `info NAME`. Flags: `--frozen`, `--offline`. See [packages](packages-dependencies-workspaces.html).
- **`blood cache prune [--max-gb N] [--dry-run]`:** auto-prunes oldest eligible entries to 85% above 10 GiB (`BLOOD_CACHE_MAX_GB=N` or `0`/`off`/`none`).
- **`blood toolchain` / `update`:** `install`, `list`, `default`, `use` (no `v` prefix). `update --check` exits `0` current/paused, `1` available, `2` error/offline.
- **`blood lsp [--stdio]`:** diagnostics, hover, go to definition, symbols, folding (no completion/rename/references yet).
- **`blood rewrite`:** `--list`, `--pass NAME`, `--to X.Y.Z [--from A.B.C]`, or `RULES.blood`. Previews by default; `--apply` requires a clean Git tree (or `--allow-dirty`). See [toolchain versions](toolchain-versions-upgrades.html).

:::exercise Query, test, and build without guessing
In a fresh `hello` package, list public signatures, inspect `hello.greet`'s signature and callers, run only `greets`, and build `./hello-release`.

:::answer Show the commands
```bash title="Terminal"
blood new hello && cd ./hello
blood map --sig 'hello.*'
blood show --sig hello.greet
blood show --callers hello.greet
blood test -k greets
blood build hello.main -o ./hello-release
./hello-release                        # hello from hello
```
Add `--format=json` to `show` or `map` for scripts.
:::
:::

## Next

Read [understand a Blood project](blood-project-layout.html), [files, namespaces, and visibility](files-namespaces-visibility.html), or try the [command-line capstone](capstone-cli.html).
