Blood changes quickly and names its concepts precisely, so this page gathers the vocabulary you will meet across the guides, then walks through the upgrade workflow for a pre-alpha compiler. Use it when a diagnostic, manifest, or migration note uses a term you have not seen defined, or when you are moving a project from one `0.0.x` release to the next.

The terminology is checked against the 0.0.27 guides (`naming`, `style`, `ownership`, `effects`, `testing`, `packages`, `upgrading`, `traps`) and the `docs/style.md` contract. Where a feature is a planned direction rather than live behavior, the text says so.

## Canonical vocabulary and naming

Blood's lexicon is closed for operations and open for domain nouns. The same verbs appear across `std` and first-party packages, so learning them once tells you what a call does before you open its docs.

| Rule | Meaning |
|---|---|
| The path is the first word | `csv.parse_row`, `sql.Error`, `tls.io.Handshake.client`; callers already see the namespace, so do not repeat it |
| The verb predicts ownership | Dot calls hide the receiver's `mut`/`move`; the verb says whether a call borrows, copies, changes, or consumes |
| The signature declares failure and effects | `fails` and `needs` carry them; never add `_exn`, `io_`, `_async`, or generic `try_` |
| Name only the difference | `remove` keeps order and `swap_remove` fills the hole with the last element; `Map.remove` swaps and `Map.shift_remove` preserves order |
| Full words by default | `Options`, `Config`, `Context`, `Error`, `capacity()`; keep only ubiquitous short forms such as `id`, `len`, `fd`, `url`, `gpu`, `svg`, `json` |

Canonical case: `snake_case` for files, functions, and fields; `UpperCamel` for types and variants; `SCREAMING_SNAKE_CASE` for constants; `kebab-case` for app folders and app package names; `*_tests.blood` for sibling tests. Ordinary source files live at the package root; dot-chain package names when they clarify call sites, and avoid `util.*`, `misc.*`, and `common.*`.

Conversion verbs: `as_*` reads the same data another way (a view, or an `Option` from a tagged value; chain `.to_owned()` to copy when no `to_*` twin exists). `to_*` borrows and returns an owned value, `into_*` consumes the receiver and reuses storage, and `from_*` constructs or validates. `to_*`, `into_*`, and `from_*` may declare `fails`; do not add `try_from_*`. A failed consuming conversion must dispose of ownership or return a `Result` holding the input. `as_*` borrows, `to_*` copies, `into_*` consumes, `from_*` constructs.

Mutation and lifecycle: `with_*` borrows a `Copy` receiver and consumes an owning one; `Vec.with_capacity` is a constructor, not a config step. Getters are bare nouns (`timeout()`). `take()` empties a slot, `pop()` shortens from the end, `remove()` removes an element or key, `drain` yields while keeping capacity, `clear` drops contents and keeps capacity, `finish` ends a builder, and most `close` calls consume the handle. `std.sync.Channel.close(ch)` is a live exception: it borrows so live sinks receive `Closed` while the owner drains.

Lookup and predicates: `m.get(k)` fails `NotFound` and clones on a hit; `m.get_view(k)` borrows and returns `Option<view V>`; `m.get_cloned(k)` clones and returns `Option<V>`; `m.lookup(k)` also returns `Option<V>`. `contains(x)`, `has_*()`, `is_open()`, `is_empty()`, and `len()` ask questions; `capacity()` is the target name replacing `cap()` (`Vec` and `Bytes.cap()` remain live). Reserve `try_*` for immediate attempts that never block, wait, or grow (`Vec.try_push`, `Mutex.try_with`); never use `try_parse`.

Nouns and companions: `Error` is a typed recoverable failure, `Options` holds defaulted per-call choices, `Config` holds long-lived settings, and `Context` holds request-scoped data (ambient capabilities belong in `needs`). Spell them out, not `Opts`, `Cfg`, or `Ctx`. A declaration owned by one type is `Owner.Companion` (`Record.Kind`, `Client.Request`, `Error.Kind`). Package errors stay bare (`sql.Error`, never a `*Err` suffix). A package that is one service keeps the exact noun (`tls.Tls`, `gpu.Gpu`, `blas.Blas`, like `image.Image`), never `*.Provider`, `*.Backend`, or `*Service`.

Layers are named `Service.Impl`: `std.sys.Clock.Fixed`, `std.sys.Stdio.Null`, `std.sys.Dns.Memory`, `http.Client.Live`. Single-primary-service and dedicated backend packages may use flat `Impl` (`tls.Unaudited`, `blas.cblas.Live`, `sql.sqlite.Memory`). Suffixes carry behavior: `.Live` for real OS or network resources, `.Memory` for in-memory, `.Fixed`, `.Test`, `.Sim`, `.Null`, `.Empty`, `.Denied`, and `.TestControl` for test hooks.

Public names can be checked by setting `{"lexicon": true}` in `blood-lint.json` on non-test paths (`blood lint --help`). Style guidance adds a few vocabulary rules: use plain `let`, omit `;` and binder types when the context fixes them, name every variant in a closed `match`, use `if x is ...` for one case, hand owned values on with `match move x`, and use comprehensions for filtered copies. Make illegal states unrepresentable: prefer `Option<T>` over sentinel values, a `@derive(Copy)` enum over parallel boolean flags, and a `const` table over a switch written twice.

## Ownership and effect terms

| Term | Meaning in Blood |
|---|---|
| Owner | A value that frees its storage; `.clone()` duplicates an owner |
| Borrow | A parameter without `mut`/`move` is a read borrow; `mut x: T` is an exclusive borrow; `move x: T` takes ownership |
| View | A read-only borrow (`view T`, `view str`, a slice `s[a..b]`); views do not keep buffers alive |
| Holder | A local, field, `Vec`, or return value that holds a view; the loan ends at its last use |
| Origins | The places a view came from, inferred by the checker; `from { a, b }` sets a returned view's lender ceiling |
| Affine | The default ownership discipline: move or `.clone()`; there is no implicit copy |
| `@derive(Copy)` | Bitwise-copy type; copying is free and explicit in the type declaration |
| Linear | A type that must be consumed exactly once (`linear struct`/`linear enum`); an unconsumed value is `linear_not_consumed` |
| 24-byte inline buffer | On 64-bit hosts `buf<T>`/`Vec<T>` is 24 bytes `{ ptr, len, cap }`; `str` is 24 bytes and stores up to 23 bytes inline |
| Zero-RC | No hidden reference counting or copy-on-write on ordinary buffers; `.clone()` makes independent storage |
| Shared atomic RC | `Shared<T>`, `Channel<T>`/`Sink<T>`, and `std.sys.Waker` use atomics; `Shared<T>` is linear |
| Zero-copy transfer | `Bytes.from_vec(move v)` and `b.into_vec()` move storage without copying; `b.into_str()` validates and reuses storage |
| Arena | `provide { std.mem.Arena } { .. }` scopes arena slices; leaving the block with one is `region_escape_return` |

The clone ladder is short: borrow with `view`, `get_view`, or `view_of`; `move` into a single-caller sink; own what a view shows with `.to_owned()` or `.to_vec()`; duplicate an owner with `.clone()`. A `view T` field keeps its lender live through a holder move or clone. `Vec<view str>` is accepted (`std.text.split_views`), while `Vec<str>` never views. Generic `.clone()` through `get_view` can hit `view_escapes`; use `Vec.get_cloned(i)` instead.

Effects are part of the signature: `fn f(x: T) -> U needs { S } fails { E }`. `needs { S }` names services or composite layers; a helper needs authority for every host service it provides. `fails { E }` names error types, which must satisfy `Discard`; a `fail` the row does not name is `unhandled_failure`. Tests infer their failure rows. A service is an open interface (`pub service`, including pure code); a `layer` implements it. `provide { L } { .. }` wires layers at a root program or test. Inside one `provide`, the compiler sorts distinct-service dependencies and drops stateful layers in reverse construction order. Wrapping layers (`layer S.Wrap: S needs { S }`) stack left-to-right above the base, so `provide { S.Live, S.Auth, S.Log }` puts `S.Log` closest to the body. Single-service layers are written bare (`provide { std.sys.Clock.Fixed }`, `provide { std.sys.Stdio.Null }`); `Service = Layer` only disambiguates. `std.sys.Host` is the roots-only, lazy bundle covering Fs, Clock, Process, Net, Unix, Dns, Poll, Signals, Env, Stdio, Tty, Random, and TlsRoots; `std.os.Libc` and `std.tasks.*` are not in it.

Failure handling vocabulary: `?` propagates a failure (or returns `.None` on `Option`), `??` supplies a default and is right-associative, `try { .. } catch { .. }` handles a block, and `try f()` turns one error type into `Result<T, E>`. `defer action` runs in reverse on structured exits; `errdefer action` runs only on failure and cannot fail; traps skip both.

## Testing and verification terms

| Term | Meaning |
|---|---|
| `test "name" { assert .. }` | Inline test beside code or in a sibling `*_tests.blood`; slot in the file's namespace |
| Seeds | A test taking `(seed: u64)` runs seeds 0 through 7; `--seed S` runs one seed, `--seeds START:COUNT` sweeps a range |
| `Tape` | `(seed: u64, mut t: std.Tape)` draws generated values (`t.pick(100)`); the runner records draws and shrinks a failed `assert` |
| Replay | The runner prints a `bt1_` token that reproduces an exact seeded root; pass it to `--replay TOKEN` (no targets, `-k`, or tags) |
| `--fuzz N` or `--fuzz Ns` | VM candidate or timed search for failing draws; `--engine vm` is required for tapes, replay, fuzz, and trace |
| `MemFs` | In-memory `std.sys.Fs` layer provided in a test (`provide { std.sys.MemFs }`), or owned via `std.r#test.MemFs.new()` |
| `TempDir` | Linear `std.r#test.TempDir` (`new`, `with_prefix`, `join`, `path`, `close`, `close_quiet`, `keep`) for real scratch directories |
| Deterministic layers | `Clock.Test`, `Clock.Fixed`, `Env.Test`, `Stdio.Capture`, `Random.Fixed`, `Fs.Empty`, `Process.Test`, `Tasks.Deterministic` |
| Model checking | `pkg/verify` explores every reachable state of a finite model and reports a `Proof<A>` verdict |

`std.Tape` and `verify.property(seed:, trials:)` are VM features by default; `--engine native` and `--release` can run seeded untaped tests, but tapes, `--replay`, and `--fuzz` need `vm`. Property and model tokens are `bt1_` tokens too: pass `pkg/verify` tokens to `replay:`/`regress:`, `verify.replay_simulate`, or `Spec.replay_trace`. A replay token names an exact seeded root, allows at most 1,048,576 draws, and requires every recorded draw to be read in full.

In `pkg/verify`, `Model<S, A>` supplies `init`, `actions`, `step` (`Option<S>`), and `check`; `verify.spec<M, S, A>(model)` binds it to drivers `explore`, `liveness`, `conform`, and `linearizable` (plus `try_*` variants). Verdicts are `.Proved`, `.Bounded`, `.Sampled`, `.Violated`, and `.Unknown`; model drivers assert `.Proved` (`linearizable` with `replay` also accepts `.Sampled`). `verify.ReachTracker` catches vacuous passes by tracking `.Always`, `.Sometimes`, and `.Reachable` expectations. `MemFs`, `TempDir`, and deterministic layers keep tests fast and repeatable; see [deterministic tests with services and MemFs](deterministic-tests-services.html) and [model checking with verify](model-checking-verify.html).

## Packages, toolchains, and environment variables

A project has one `package.blood` per package; `workspace.blood` groups members with `Workspace { members: ["app", "pkg/*"] }` (`pkg/*` is one level, `pkg/**` all). `Dep` is a dependency entry with a `name`, a `source` (`.Blood` fetches the release tag matching your compiler, `.Path` names a workspace folder, `.Git` names a URL with `tag`, `branch`, or `rev`), and optional `caps`. `test_deps` holds test-only dependencies; they are not fetched for consumers. `package.lock` pins resolved contents.

`caps` limits host access to `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, and `.Scheduler`, or `[]` for none (omitted means all locally and none when fetched). A direct dependency gets at most `Dep.caps`, narrowed by its own `caps`. A transitive dependency needs a `Grant` naming the direct dependency in `via`, the `source`, and the required `caps`, `allow_ffi`, or `allow_callbacks`. `grants` live in `workspace.blood` or a standalone `package.blood`; keep one `Grant` per target, merge `caps`, and keep `via` rooted in `deps` outside tests. `test_caps` scopes tests. Set `caps` on every workspace member that should be limited; an omitted `caps` allows all even if a parent's `Dep.caps` is `[]`.

The toolchain pin is `toolchain: "X.Y.Z"` (no `v` prefix) in `workspace.blood`, or in a standalone `package.blood`. Blood searches upward, reads the pin, and switches compiler versions before loading, prompting before downloading a missing version. `BLOOD_TOOLCHAIN=X.Y.Z` overrides the pin for one invocation; `BLOOD_TOOLCHAIN=local` ignores it; `BLOOD_TOOLCHAIN_AUTO=1` skips the download prompt even without a terminal, while `=0` refuses. Without `AUTO=1`, a missing pinned version fails in CI, under an agent, or without a terminal. `BLOOD_OFFLINE=1` and `--offline`/`--frozen` refuse downloads.

| Setting | Effect |
|---|---|
| `BLOOD_TOOLCHAIN_REPO=owner/repo` | GitHub repo for compilers and Blood's own packages (default `anomalyco/blood`) |
| `BLOOD_PKG_OFFICIAL_REPO` | Overrides the official package repo URL while keeping the `.Blood` release tag |
| `BLOOD_PKG_CACHE` | Package cache outside the checkout; default `~/.cache/blood/v1/pkgs` |
| `BLOOD_PKG_ALLOW_LOCAL=1` | Testing only; lets fetched packages depend on local `file://` repos |
| `BLOOD_STD_STORE` | Precompiled `std` store; default `std-store` beside `blood`; `0`/`off`/`none` disables it |

Keep these variables set for `check`, `test`, and `build`, not only for the command that first needs them.

## Pre-alpha status, gaps, and the upgrade workflow

Blood is early pre-alpha and makes no backward-compatibility promise before 1.0. Crypto and TLS are unaudited: `std.crypto`, the BLAKE3 implementation in `std.hash`, and the crypto/TLS packages (`pkg/tls` and friends) are not for production, and their APIs will change. Windows is experimental, and some first-party packages are early. The ownership checker has known gaps, so treat safety claims as best-effort until 1.0.

:::trap Pre-alpha software
No compatibility is promised before 1.0, the ownership checker still accepts some unsafe programs, and the cryptography and TLS code is unaudited. Pin a compiler version for every repository you care about, keep secrets out of unaudited crypto paths, and treat Windows as experimental.
:::

| Missing or fixed behavior | What to do instead |
|---|---|
| No imports | Only `@prelude` names resolve bare; use full paths for `std`, `bind`, `cli`, `abi`, `ws` |
| No `dyn`, associated types, or generic trait methods | Use an `enum`, `<T: Trait>`, or a `service` with a `layer` per case |
| No implicit sharing or arithmetic overloads | `Box<T>` owns one value; write `x.to_u8()` and `x.to_u64()`, never `as` |
| No `Map.iter()` or `Vec.iter()` | Use `for_each`, `Vec.map`/`filter`/`fold`, `keys_view`, or `entries` |
| Second-class closures cannot name failures | Pass literals directly; inline `Shared.with_mutex` callbacks may `fail`/`?` via `fails E` |
| No `String` or `Substring` | Use `str` or `std.bytes.Bytes` |
| No guaranteed tail calls | Express unbounded dispatch with `loop` and `continue(...)` |
| Unseeded `Map`, `Set`, `OrderedMap` | Use `std.SecureMap<K, V>` for untrusted keys |
| `/* */`, `let mut`, `::`, bare `Some(x)` | Use `//`, plain `let`, dot paths, and `.Some(x)`/`.None` |
| `blood test` finds no tests | It exits 2; check the target and `-k` filter |

`blood` never checks for updates or sends usage data on its own. Update in this order: compiler, release notes, lockfile, rewrites, checks.

```bash title="Terminal"
blood update --check          # 0 current/no rollout, 1 available, 2 error
blood update                  # installs and sets default on POSIX
blood toolchain use 0.0.27    # writes the manifest pin
blood pkg update              # refreshes package.lock before rewrites
blood rewrite --list          # built-in passes (--json supported)
blood rewrite --to 0.0.27     # preview cumulative rewrites from the pin
blood rewrite --to 0.0.27 --apply
blood lint --fix --dry-run
blood lint --fix
blood test && blood check && blood lint
```

`blood update` updates only `~/.blood/toolchains/` on POSIX, prints `UPGRADE.md` when the release ships one, keeps an existing `toolchain:` pin, and accepts `--offline` and `--json`; `--offline` or `BLOOD_OFFLINE=1` exits 2. On Windows it prints `install.ps1` steps. `blood toolchain` manages installed compilers with `install <X.Y.Z>`, `list`, `default <X.Y.Z>`, and `use <X.Y.Z>`; Windows lacks `install`, automatic download, and `default`.

Release archives (and release assets) ship migrations and the agent skill: on POSIX under `~/.blood/toolchains/v<X.Y.Z>/share/migrations/` and `share/skill/`; on Windows under `%LOCALAPPDATA%\Programs\Blood\share\blood\migrations\` and `share\blood\skill\`. Migrations hold `UPGRADE.md`, `api-diff.txt`, and `to-*.blood`. Read `UPGRADE.md` first and refresh local skill copies. POSIX refuses group- or world-writable manual extracts (`0775`); run `chmod -R go-w <dir>` before using one.

Package order matters. `.Blood` dependencies lock to `refs/tags/v<X.Y.Z>`, so run `blood pkg update [NAME]` (which changes `package.lock` only) after bumping the compiler and before `blood rewrite --to`; stale lock refs fail preview too. On older pins, prefix `BLOOD_TOOLCHAIN=local` or `BLOOD_TOOLCHAIN=X.Y.Z`. `blood pkg fetch` fetches and verifies `package.lock`; `--offline` keeps the lock, and `--frozen` checks the cache offline. `blood pkg update` accepts `--dry-run` and `--offline` but no `--frozen`.

`blood rewrite --to X.Y.Z [--from A.B.C] [--apply]` composes bundled `to-*.blood` migrations in `(from, to]`, stops at a `bridge`, and bumps the root manifest's `toolchain:` unless `--in DIR` is used. It reads only `toolchain:`; pass `--from` when the project is unpinned or the pin was already bumped. On trusted pins below `0.0.26`, prefix `BLOOD_TOOLCHAIN=local`. `--pass NAME [--apply] [--in DIR]...` previews one syntax pass, and `blood rewrite RULES.blood [--from A.B.C] [--apply]` runs a migration file (`schema_version: 1`, rules `.Rename`, `.Replace`, `.Note`, `.Pass`). Rewrites operate on the live filesystem on POSIX (Windows exits 2), accept repeatable relative `--in DIR` and `--json`, and refuse `--list` combined with other flags. `--apply` requires a clean Git tree, including `package.lock` and untracked files; commit first or pass `--allow-dirty` (one untracked `RULES.blood` is allowed).

Idempotent built-in passes:

| Pass | Rewrites |
|---|---|
| `namespace-semicolon` | Strips a trailing `;` on `namespace` |
| `explicit-visibility` | Adds `pub` to bare top-level items (not `test`/`impl`) and bare struct fields |
| `bare-match-variant` | Drops empty `{}`/`{ .. }` on `.V` in `match`, `is`, and `let ... else` |
| `leading-dot` | `E.V` to `.V` where type-check stays clean (batch) |
| `callable-type` | Pipe closure types to `A -> R`; drops extra one-param parens |
| `attribute-syntax` | `=`-keyed attr args to `:`; drops empty `@attr()` parens |
| `drop-batches` | Drops default-equivalent `batches:` in `package.blood` (else refuses; batch) |

`flip-visibility` is disabled (reserved, non-idempotent; it is not in `--list` and exits 2). `.Rename` and `.Note` overlay removed externals; `.Replace` is typed and exact against live `pub` paths, so it runs before the pin bump. `.Rename` re-stages and skips `x.method()` calls that could be unpaired local moves.

Finish with lint autofix and verification. `blood lint --fix --dry-run` previews the four autofixable rules (`redundant_self_copy`, `needless_clone`, `dead_provide_arena`, `needless_get_cloned`); `blood lint --fix` writes directly without a clean-tree check, aborts on an overlay error, and requires `--dry-run` with `--frozen`. Then run `blood test`, `blood check`, and `blood lint`, plus `blood build` for binaries. The full command reference is in [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html), and manifest details are in [packages, dependencies, and workspaces](packages-dependencies-workspaces.html).

## Learning path and related lessons

If you are new to Blood, follow the start of [the curriculum](../index.html#curriculum): [install Blood and run your first program](install-blood.html), [tour the toolchain](tour-the-toolchain.html), and [understand a Blood project](blood-project-layout.html). From there the language core leads into ownership, effects, testing, concurrency, packages, and professional practice, and the [capstones](../index.html#capstones) turn those pieces into complete programs. Keep [syntax quick reference](syntax-quick-reference.html) and [standard library cheat sheet](std-cheat-sheet.html) open while you work, and read [diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html) when a refusal or trap needs decoding.
