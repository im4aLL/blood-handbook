Concise glossary of Blood 0.0.27 terminology, naming conventions, manifest settings, and the pre-alpha upgrade workflow. Checked against the 0.0.27 guides (`naming`, `style`, `ownership`, `effects`, `testing`, `packages`, `upgrading`, `traps`).

## Naming conventions

| Rule | Example / meaning |
|---|---|
| Path is the first word | `csv.parse_row`, `sql.Error`, `tls.io.Handshake.client` |
| Verb predicts ownership | `as_*` borrows, `to_*` copies, `into_*` consumes, `from_*` constructs (no `try_from_*`) |
| Effects in signature | Use `needs`/`fails`, never `_exn`, `io_`, `_async`, or generic `try_` |
| Name only the difference | `Map.remove` swaps; `Map.shift_remove` preserves order |
| Full words | `Options`, `Config`, `Context`, `Error`, `capacity()` (keep `id`, `len`, `fd`, `url`, `gpu`, `svg`, `json`) |
| Casing | `snake_case` files/fns/fields; `UpperCamel` types/variants; `SCREAMING_SNAKE_CASE` consts; `kebab-case` apps; `*_tests.blood` tests |
| Lookups & predicates | `get` (`fails NotFound`, clones), `get_view` (borrows), `get_cloned`/`lookup` (`Option<V>`), `contains`, `has_*`, `is_*`, `try_*` (non-blocking only) |
| Lifecycle | `take()` empties slot; `pop()` shortens end; `drain`/`clear` keep cap; `finish` ends builder; `close` consumes (`Channel.close` borrows) |
| Companions & layers | `Owner.Companion` (`Record.Kind`); single-service package keeps noun (`tls.Tls`); layers `Service.Impl` (`.Live`, `.Memory`, `.Fixed`, `.Test`, `.Sim`, `.Null`, `.Empty`, `.Denied`, `.TestControl`) |

Check public names with `{"lexicon": true}` in `blood-lint.json`.

## Ownership, effect, and test terms

| Term | Meaning |
|---|---|
| Owner / Borrow / View | Owners free storage (`.clone()` duplicates). Params borrow; `mut` exclusively; `move` transfers. `view T` is read-only and does not extend lifetime. |
| Holder / Origins | Values holding a view; `from { a, b }` sets the lender ceiling. |
| Affine / `Copy` / Linear | Default is affine (move or clone). `@derive(Copy)` copies bitwise. `linear` must be consumed once (`linear_not_consumed`). |
| Buffers & RC | `Vec<T>` is 24 B `{ ptr, len, cap }`; `str` is 24 B (23 inline). Zero hidden RC; `Shared<T>`, `Channel<T>`, `Waker` use atomic RC (`Shared<T>` is linear). |
| Zero-copy / Arena | `Bytes.from_vec`, `into_vec`, `into_str` reuse storage. Arena slices cannot escape `provide { std.mem.Arena }` (`region_escape_return`). |
| `needs` / `fails` / `provide` | Effects in signatures (`unhandled_failure` if omitted). `provide { L } { .. }` wires layers; wrapping layers stack left-to-right. |
| `std.sys.Host` | Lazy root bundle: Fs, Clock, Process, Net, Unix, Dns, Poll, Signals, Env, Stdio, Tty, Random, TlsRoots (excludes `std.os.Libc`, `std.tasks.*`). |
| Seeds / `Tape` / Replay | `(seed: u64)` runs 0..7 (`--seed`, `--seeds`). `std.Tape` shrinks failures; `bt1_` token replays via `--replay` (requires `--engine vm`). |
| `--fuzz N` / `--fuzz Ns` | VM search for failing draws. |
| `MemFs` / `TempDir` | In-memory `Fs` layer; linear scratch dir (`new`, `with_prefix`, `join`, `path`, `close`, `close_quiet`, `keep`). |
| `pkg/verify` | Finite `Model<S, A>` explorer: `explore`, `liveness`, `conform`, `linearizable`; verdicts `.Proved`, `.Bounded`, `.Sampled`, `.Violated`, `.Unknown`; `ReachTracker` prevents vacuous passes. |

See [deterministic tests with services and MemFs](deterministic-tests-services.html) and [model checking with verify](model-checking-verify.html).

## Packages, toolchains, and env vars

- Manifests: `package.blood` per package; `workspace.blood` with `Workspace { members: ["app", "pkg/*"] }`. `Dep` uses `.Blood`, `.Path`, or `.Git` (`tag`/`branch`/`rev`). `package.lock` pins resolved contents; `test_deps` are test-only.
- Capabilities: `caps` restricts `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, `.Scheduler` (`[]` = none). Transitive deps need a `Grant` with `via`, `source`, `caps`, `allow_ffi`, or `allow_callbacks`.
- Toolchain pin: `toolchain: "X.Y.Z"` (no `v`).

| Env var / flag | Effect |
|---|---|
| `BLOOD_TOOLCHAIN=X.Y.Z` / `local` | Override or ignore manifest pin |
| `BLOOD_TOOLCHAIN_AUTO=1` / `0` | Skip download prompt or refuse downloads |
| `BLOOD_OFFLINE=1`, `--offline`, `--frozen` | Refuse downloads |
| `BLOOD_TOOLCHAIN_REPO=owner/repo` | Compiler & package repo (default `anomalyco/blood`) |
| `BLOOD_PKG_OFFICIAL_REPO` | Override official package repo URL |
| `BLOOD_PKG_CACHE` | Package cache (default `~/.cache/blood/v1/pkgs`) |
| `BLOOD_PKG_ALLOW_LOCAL=1` | Test-only: allow `file://` transitive deps |
| `BLOOD_STD_STORE` | Precompiled `std` store (`0`/`off`/`none` disables) |

## Pre-alpha status and workarounds

:::trap Pre-alpha software
No backward compatibility is promised before 1.0, the ownership checker has known gaps, crypto/TLS (`std.crypto`, `std.hash.Blake3`, `pkg/tls`) are unaudited, and Windows is experimental. Pin a compiler version per repo.
:::

| Missing / quirk | Workaround |
|---|---|
| No imports | Full paths (`std`, `bind`, `cli`, `abi`, `ws`); only `@prelude` is bare |
| No `dyn`, assoc types, generic trait methods | Use `enum`, `<T: Trait>`, or `service` + `layer` |
| No implicit sharing / `as` / `String` | `Box<T>`, `x.to_u8()`/`x.to_u64()`, `str`/`Bytes` |
| No `Map.iter()` / `Vec.iter()` | `for_each`, `map`/`filter`/`fold`, `keys_view`, `entries` |
| No guaranteed tail calls | `loop` + `continue(...)` |
| Unseeded `Map`, `Set`, `OrderedMap` | `std.SecureMap<K, V>` for untrusted keys |
| `/* */`, `let mut`, `::`, bare `Some(x)` | `//`, plain `let`, dot paths, `.Some(x)`/`.None` |
| `blood test` matches 0 tests | Exits `2`; check target and `-k` |

## Upgrade workflow

Update in order: compiler, release notes (`UPGRADE.md`), lockfile, rewrites, lint, checks.

```bash title="Terminal"
blood update --check          # 0 current, 1 available, 2 error
blood update                  # POSIX: installs & sets default
blood toolchain use 0.0.27    # writes manifest pin
blood pkg update              # refresh package.lock before rewrites
blood rewrite --list          # built-in passes (--json supported)
blood rewrite --to 0.0.27     # preview cumulative rewrites
blood rewrite --to 0.0.27 --apply
blood lint --fix --dry-run
blood lint --fix
blood test && blood check && blood lint
```

- `blood toolchain` has `install`, `list`, `default`, `use` (Windows lacks `install`, auto-download, `default`).
- Migrations live in `~/.blood/toolchains/v<X.Y.Z>/share/migrations/` (POSIX) or `%LOCALAPPDATA%\Programs\Blood\share\blood\migrations\` (Windows). POSIX refuses group/world-writable extracts (`chmod -R go-w <dir>`).
- `blood rewrite --apply` needs a clean Git tree (or `--allow-dirty`). `--pass NAME` runs one pass; `RULES.blood` runs `.Rename`, `.Replace`, `.Note`, `.Pass`.

| Built-in pass | Rewrites |
|---|---|
| `namespace-semicolon` | Strips trailing `;` on `namespace` |
| `explicit-visibility` | Adds `pub` to bare items/fields |
| `bare-match-variant` | Drops empty `{}`/`{ .. }` on `.V` in patterns |
| `leading-dot` | `E.V` to `.V` where type-check stays clean |
| `callable-type` | Pipe closure types to `A -> R` |
| `attribute-syntax` | `=`-keyed attr args to `:`; drops empty `@attr()` |
| `drop-batches` | Drops default-equivalent `batches:` in `package.blood` |

`blood lint --fix` autofixes `redundant_self_copy`, `needless_clone`, `dead_provide_arena`, and `needless_get_cloned`. See [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html) and [packages, dependencies, and workspaces](packages-dependencies-workspaces.html).

## Related lessons

Start at [the curriculum](../index.html#curriculum): [install Blood](install-blood.html), [tour the toolchain](tour-the-toolchain.html), [project layout](blood-project-layout.html). Reference: [syntax quick reference](syntax-quick-reference.html), [std cheat sheet](std-cheat-sheet.html), [diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html), and [the capstones](../index.html#capstones).
