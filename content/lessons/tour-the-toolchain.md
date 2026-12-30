The `blood` command is the whole toolchain: one binary handles scaffolding, checking, linting, testing, building, running, inspecting symbols, benchmarking, profiling, packages, caches, compiler versions, updates, the language server, offline guides, and source rewrites. Knowing which verb to reach for, and which global flags change its behavior, is most of the daily workflow.

This lesson tours all eighteen verbs, then walks the loop you will repeat while developing, the query commands that answer questions about existing code, and the maintenance commands that keep projects and the shared cache healthy.

## The verbs at a glance

Run `blood --help` for the twelve everyday verbs, `blood --help-all` for every synopsis grouped by task, and `blood <verb> -h` for one verb's usage and accepted global flags.

| Verb | Common form | What it does |
|---|---|---|
| `new` | `blood new [PATH] [--name PKG] [--lib \| --workspace]` | Scaffold a binary package, library, or workspace without overwriting existing files. |
| `load` | `blood load [--stage-only] DIR` | Stage and check a package or workspace root, or only stage it with `--stage-only`. |
| `check` | `blood check [PATH \| SYM...]` | Typecheck and ownership-check the workspace; `--json` gives a structured report. |
| `lint` | `blood lint [--fix [--dry-run]] [--dead [--entry NAME]...] [NAME \| FILE...]` | Run soundness, style, and dead-code lints. |
| `test` | `blood test [TARGET...] [-k TEXT]... [flags]` | Build and run tests, with filtering, seeds, fuzzing, replay, tracing, and reports. |
| `run` | `blood run [--dev \| --release] [ENTRY \| FILE.blood] [-- ARGS...]` | Build and execute a package entry or a standalone script. |
| `build` | `blood build [ENTRY] [-o OUT] [--dev \| --release] [flags]` | Compile a binary, shared library, static library, dynamic library, or LLVM IR. |
| `show` | `blood show [--sig [--docs] \| --docs \| --callers \| --expanded] SYM...` | Print a definition's source, signature, docs, callers, or derive expansions. |
| `map` | `blood map [PATH \| GLOB...] [--sig] [--docs] [--deps] [--outline] [flags]` | Print the workspace tree, module dependencies, outlines, public signatures, and more. |
| `bench` | `blood bench [-k SUBSTR] [--samples N] [--compare REF] [TARGET...]` | Time every public `bench_*` function and compare runs. |
| `profile` | `blood profile [ENTRY \| TARGET...] [flags]` | Diagnose runtime and compiler performance in one screen. |
| `pkg` | `blood pkg add\|remove\|update\|lock\|fetch\|why\|info\|search` | Manage dependencies, lockfiles, and the offline package catalog. |
| `cache` | `blood cache prune [--max-gb N] [--dry-run]` | Trim rebuildable entries in the shared host cache and the active store. |
| `toolchain` | `blood toolchain install <ver> \| list \| default <ver> \| use <ver>` | Download, list, default, and pin compiler versions. |
| `update` | `blood update [--check] [--offline]` | Check for or install the latest stable compiler. |
| `lsp` | `blood lsp [--stdio]` | Run the read-only language server over stdin and stdout. |
| `guide` | `blood guide [topic \| list]` | Print offline reference cards: overview, `std`, or a topic. |
| `rewrite` | `blood rewrite (--to VERSION [--from VERSION] \| --pass NAME \| RULES.blood) [--apply]` | Preview or apply release migrations and built-in source rewrites. |

Global flags may appear before the verb or after it where the verb accepts them: `--db DIR`, `--store-branch NAME` (not accepted by `test`), `--json`, `--format=tty|compact|json`, `--color WHEN`, `--no-color`, `--frozen`, `--read-only-store`, `--all-errors`, and `--self-profile` with its JSON and trace variants. Output defaults to compact formatting when stdout is not a terminal or when the environment looks like CI or an agent harness. `run` and `lsp` reserve stdout for the child process or protocol, so they reject `--json` and accept only the non-JSON formats.

## The everyday loop: load, check, lint, test, run, build

You rarely need to think about staging. `check`, `test`, `lint`, and `build` automatically synchronize disk edits into the workspace's store before running. `blood load .` exists to bind a checkout up front and check the whole workspace; `blood load --stage-only .` skips checking and is useful in compiler work or before read-only runs. Pass a package or workspace root, not a member directory inside a workspace.

`blood check` is the fast correctness gate: it typechecks and checks ownership, prints a clean verdict (`ok: check` in compact output) on success, and exits 1 on diagnostics. Running outside a `package.blood` or `workspace.blood` tree exits 2. You can narrow it to paths or symbol names, and `blood check --json` returns `ok` plus a diagnostics list for tooling.

`blood lint` checks soundness, style, and dead code. `blood lint` alone reports without editing; `blood lint --fix --dry-run` previews machine-applicable fixes, and `blood lint --fix` applies them to the named targets or the whole tree. `blood lint --dead` lists definitions nothing reaches, with `--entry NAME` marking additional roots. Exit codes are 0 when clean or advice-only, 1 when warnings, dead findings, check failures, or refusals were reported, and 2 for invalid config, usage errors, missing targets, or a missing project. Optional rules live in `blood-lint.json`, including the `lexicon` naming rules.

`blood test` is where the inner loop lives. Write `test "name" { assert ... }` beside the code or in a sibling `*_tests.blood` file, then filter and inspect:

| Flag | Use |
|---|---|
| `TARGET...` | Limit to files, packages, or a symbol; non-test targets run their sibling tests and one-hop callers. `--all-reaching` widens the search. |
| `-k TEXT`, `--exact`, `--list` | Filter by test name, require an exact name match (`--exact` needs `-k`), or list without running. |
| `--tag A,B`, `--skip-tag A` | Select or exclude tagged tests. |
| `-x`, `--fail-fast`, `--show-output`, `--update` | Stop on first failure, show captured output, or update `expect` snapshots. |
| `--dev`, `--release` | Run at `-O0` (default) or `-O3`. |
| `--guard[=underflow]`, `--asan`, `--tsan`, `--ubsan` | Enable overflow guards or one sanitizer. |
| `--seed N`, `--seeds N\|START:COUNT`, `--fuzz N\|Ns`, `--replay TOKEN` | Control generated inputs, search for a failing input, or replay a token. |
| `--engine vm\|native`, `--trace TEST\|TOKEN`, `--timeout SEC\|TEST=SEC` | Choose the execution engine, trace one test case, or set timeouts. |
| `--slowest N`, `--last`, `--failed` | Show the slowest tests, print the last report, or rerun the last failures. |

A test run prints a summary with `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, and `refused` counts, plus `cached` when results came from the store; it starts with `ok` when clean. No test matching the filters exits 2. `dbg(expr)` is the quick debugging tool: it prints to stderr with a `file:line` prefix, returns the value unchanged, and needs no service. Release builds and `--emit ir` strip `dbg`, so it never slows a shipped binary.

`blood run` builds a development binary by default and executes it. With no operand it runs the package's `entry`; you can name another entry or a single `.blood` file, and arguments after `--` go to the program. `--release`, `--symbols`, `--target TRIPLE`, and `--offline` are available. `blood build` produces a release binary by default; `blood build hello.main -o ./hello-bin` is the everyday form, and `--dev` gives an unoptimized build. Build flags cover `--opt 0|1|2|3|s|z`, `--lto off|thin|full`, `--pgo off|generate[=DIR]|use=PATH`, `--asan`/`--tsan`/`--ubsan`, `--symbols`, `--emit exe|dylib|cdylib|staticlib|ir`, `--emit-header PATH`, `--rt-prefix NAME`, `--state-type TYPE`, `--target TRIPLE`, `--wasm-stack-size BYTES`, and `--offline`. Builds and checks never edit source files.

```blood title="demo.blood"
namespace demo

fn double(n: u64) -> u64 {
    let out = n * 2
    dbg(out)
    out
}

test "doubles a number" {
    assert double(21) == 42
}
```

With that file in a package, `blood test -k double` runs one test, and `dbg(out)` writes a line to stderr while returning `42`. Use `--show-output` if you want captured output shown on passing runs.

### The store and read-only runs

Since v0.0.23, Blood keeps its store and caches outside your project, in `~/.cache/blood` (`$XDG_CACHE_HOME/blood` when set; `%LOCALAPPDATA%\blood\cache` on Windows). `BLOOD_CACHE_DIR` overrides the cache root, and `--db DIR` (or `BLOOD_DB`) points at another store. The project gains no `.blood` directory; old `.blood/store*` folders are unused.

`--read-only-store` disables automatic disk synchronization and refuses changed files. It requires an accepted head, so if Blood answers `--read-only-store needs an accepted head`, run `blood check` first. `--frozen` means locked plus offline with caching enabled; it is the flag for reproducible CI runs.

## Query code and learn the language: show, map, guide

`blood show` answers "what is this and who uses it" in one call, and accepts several names at once to amortize opening the store:

```bash title="Terminal"
blood show --sig hello.greet
blood show --docs std.text.join
blood show --callers hello.greet
blood show --callers --kind calls --all hello.greet
blood show --expanded std.Malformed
blood show --sig 'std.Vec.*'
```

Without a mode flag, `show` prints the full source. `--sig` prints one-line signature headers, `--docs` adds stripped `///` docs, `--callers` finds uses (narrow with `--kind calls|types|traits|impls|all` and widen with `--all`), and `--expanded` prints the code a `@derive` generates. Only one of `--sig`/`--docs`, `--callers`, and `--expanded` may be used at a time.

`blood map` is the structural view. By default it prints a workspace tree; `--outline` shows definitions, `--deps` shows module dependencies, `--hotspots` and `--smells` flag maintenance signals, `--kind fn|type|trait|impl|test` filters, and `--names` prints bare qualified names. `--sig` and `--docs` make it an index of public signatures or summaries:

```bash title="Terminal"
blood map --sig 'std.text.*'
blood map --sig 'hello.*'
blood map --outline .
blood map --deps
blood map --sig std/bytes.blood
```

`map` accepts symbol globs, filesystem paths, `.blood` files, and globs such as `pkg/**/*.blood`; add `--in DIR` to scope a query and `--all` to include private definitions that the default listing hides. Both `show` and `map` cover `std`, workspace members, and added packages.

`blood guide` is the offline manual. With no argument it prints a one-screen overview: a minimal package, the core laws of the language, the workflow, and the verb list. `blood guide std` prints a compact card of everyday `std` signatures. `blood guide list` lists every topic, and `blood guide <topic>` prints that topic's offline reference card. The topics include `language`, `ownership`, `effects`, `bytes`, `packages`, `concurrency`, `testing`, `ui`, `perf`, `ffi`, `style`, `naming`, `traps`, and `upgrading`.

## Measure, package, and maintain

`blood bench` runs every public `bench_*` function with the signature `mut b: std.perf.Bencher -> u64`. Benchmarks must be free of `needs`, `fails`, `requires`, and type parameters; a matched benchmark declaring `needs` exits 1 before anything runs. Use `-k SUBSTR` to filter, `--samples N`, `--warmup-ms MS`, and `--min-ms MS` to control sampling, `--hw` to report machine details, `--save TAG` and `--compare REF` to store and compare a baseline, and `--sums TSV` or `--twin NAME` for external reporting.

```blood title="bench_demo.blood"
pub fn bench_sum(mut b: std.perf.Bencher) -> u64 {
    let acc: u64 = 0
    while b.step() {
        acc = acc.wrapping_add(1)
    }
    acc
}
```

`blood profile ENTRY` produces a one-screen runtime and compiler performance diagnosis. `--lines` attributes time to source lines, `--callers SUBSTR` shows callers of a function, `--alloc` and `--heap-live` report allocations and surviving heap, `--static` and `--prove` inspect checks left in the code, `--fn SUBSTR --asm` prints a function's assembly, `--save` and `--compare` detect regressions, and `--against CMD` runs two programs in pairs. Profile checks program stdout across runs unless you pass `--no-checksum`. The [performance lesson](performance-bench-profiling.html) covers benchmarks, budgets, and profiling in more detail.

`blood pkg` manages dependencies without a central registry. `blood pkg search [QUERY...]` queries the built-in first-party catalog offline and works outside a project; `blood pkg add NAME --dry-run` previews a dependency change; `blood pkg add csv` adds a first-party package; `blood pkg add github:owner/repo@v1.0.0` adds a Git dependency; `blood pkg remove`, `update`, `lock`, `fetch`, `why NAME`, and `info NAME` round out the set. `blood pkg add` prints missing `Grant`s and flags without editing, and `info` reads `package.lock` and workspace data only. `--frozen` and `--offline` keep package operations reproducible. See [packages, dependencies, and workspaces](packages-dependencies-workspaces.html) for manifest and workspace details.

`blood cache prune [--max-gb N] [--dry-run]` trims the shared host cache and the active store's rebuildable objects, generated caches, and eligible package downloads; `--max-gb 0` clears all eligible entries and `--dry-run` only reports. Automatic pruning trims the oldest eligible entries to 85 percent once the cache exceeds 10 GiB; set `BLOOD_CACHE_MAX_GB` to a whole number, or `0`, `off`, or `none` to disable it. The automatic pass skips the package cache, run scratch space, PGO profiles, dev object caches, external overrides, and `--db` stores; the manual `cache prune` can clear more of those.

`blood toolchain` manages installed compilers: `install <X.Y.Z>`, `list`, `default <X.Y.Z>`, and `use <X.Y.Z>` to write a manifest pin. Versions have no `v` prefix. `blood update [--check] [--offline]` checks for or installs the latest stable compiler; `--check` exits 0 when current or newer (or when a rollout pauses or excludes this install), 1 when an update is available, and 2 on error or offline. On Windows, `update` prints installer steps instead of installing.

`blood lsp [--stdio]` runs the read-only language server: errors while typing, hover, go to definition, symbols, and folding, without completion, rename, or find references yet. It speaks over stdin and stdout and is how the Neovim setup gets diagnostics.

`blood rewrite` migrates source safely by previewing first. `blood rewrite --list` shows built-in passes; `blood rewrite --pass NAME` previews one pass; `blood rewrite --to X.Y.Z [--from A.B.C]` composes bundled release migrations in `(from, to]`, stops at a bridge release, and updates an existing root `toolchain:` pin unless `--in DIR` is given; and `blood rewrite RULES.blood` runs a declarative `Migration` file. Add `--apply` to write. Applying requires a clean Git tree including `package.lock` and untracked files, unless you pass `--allow-dirty`. Live rewrites run on macOS and Linux; `--list` only reports the built-in passes and rejects other flags. The [toolchain versions lesson](toolchain-versions-upgrades.html) walks through the full upgrade workflow.

:::exercise Query, test, and build without guessing

In a fresh `hello` package, find every public symbol in the package, inspect the signature and callers of `hello.greet`, run only the `greets` test, and build a release binary at `./hello-release` without opening any source file.

:::answer Show the commands

```bash title="Terminal"
blood new hello
cd ./hello
blood map --sig 'hello.*'
blood show --sig hello.greet
blood show --callers hello.greet
blood test -k greets
blood build hello.main -o ./hello-release
./hello-release
```

`blood map --sig 'hello.*'` lists the package's public signatures, `show --sig` prints `greet`'s header, `--callers` finds its uses (including `main` and the test), `test -k greets` runs one test, and the built binary prints `hello from hello`. Add `--format=json` to `show` or `map` when you want those results in a script.
:::
:::

## What comes next

You now know what every verb does, how the everyday loop moves from disk to store to binary, and how read-only stores, caches, packages, and toolchains fit together. Continue with [understand a Blood project](blood-project-layout.html) to see every file a package can contain, then [files, namespaces, and visibility](files-namespaces-visibility.html) for the language rules behind those files. For a full build using these verbs, try the [command-line capstone](capstone-cli.html).
