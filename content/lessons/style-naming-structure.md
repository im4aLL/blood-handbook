Blood style is part of the API. A name predicts what a call borrows, copies, mutates, or consumes; a manifest and folder tree show capability and dependency boundaries; a function signature carries its failures and services, so the name does not repeat them. These rules are crossroads, not decoration: they make code easier to read, review, and rewrite across pre-alpha releases.

This lesson collects the prefer and avoid idioms, the canonical naming vocabulary and suffixes, visibility guidance, fluent configuration and build DSL patterns, package and file layout rules, and conventions for test names, comments, and docs. The offline cards `blood guide style` and `blood guide naming` carry the same rules, and the canonical vocabulary is also collected in [glossary and upgrade notes](glossary-upgrade-notes.html).

## Prefer and avoid in everyday code

Write plain `let`: omit trailing semicolons, binder types, generic arguments, and numeric suffixes when context fixes them. Keep one cue such as `0u8` when the type of a literal would be ambiguous. Use `xs.len()` and leading-dot variants such as `.Some(v)`.

A loop that filters and collects has a shorter form. Start with the loop:

```blood
let names: Vec<str> = []
for entry in entries {
    if entry.ok {
        names.push(entry.name.clone())
    }
}
```

Then let the comprehension say which names belong in the list:

```blood
let names = [entry.name.clone() for entry in entries if entry.ok]
```

The `.clone()` stays. Each name belongs to the new list, and the copy is worth seeing.

| Prefer | Avoid |
|---|---|
| `let i: u64 = 0` and `i += 1` | `let mut i` |
| `loop (i: u64 = 0) { if at_end { break i } else { continue(i + 1) } }` | `recur(..)` |
| `.Some(x)`, `.None`, `.Ok(x)`, `.Err(e)` | `Option.Some { value: x }` |
| `f()?`, `f() ?? v`, `f() catch { E { .. } => v }` | `match (try f())` |
| `if x is .Some(v)` and `let .Some(v) = x else { return }` | two-arm `match` |
| `s.len()`, `v.len()`, `m.len()` | `s.len` |
| `get_view` or `get_cloned` | `v.get(i)?` when you want an `Option` |
| `pub` on exports and `priv` on hidden items | bare new items |
| `@derive(Copy)` | `copy struct` |
| `provide { std.mem.Arena } { work() }` | `region { work() }` |
| `[]`, `Vec.filled(n, 0)`, `Map.new()` | `[0; n]` for `Vec`, repeated generic arguments |
| `std.u64.MAX`, `fail .BadInput`, `Malformed { at: 0 }` | `u64::MAX`, `fail MyError.BadInput` |
| `for i in 0..n`, `1..=n`, guard `x if ...` | typed binder, range pattern |
| `xs.filter { x => x.ok }`, `A -> B` | pipe closure syntax, `|A| -> B` |
| `std.sys.Stdio.write_out(s)?` in a `Host` program | `std.os.print` (raw FFI) |
| `pub fn main() -> u8` for an exit code | `std.os.exit(1)` |
| `std.os.args()[0]` for the first argument | `std.os.args()[1]` |

Match idioms also matter. Name every variant in a `match` over a closed enum; for one case, write `if x is .Some(v) { use(v) }`. Hand owned values on with `match move x { ... }`. Use `m.get_view(k)` when a borrow will do and `m.get_cloned(k)` when you need an owned clone. `m.get(k) ?? d` gives a fallback on a miss, but it still clones on a hit. Use `errdefer close(move h)` for failure cleanup.

Model states so impossible combinations cannot exist. A door with two booleans can be open and locked at once:

```blood
@derive(Copy) pub struct Door { pub open: bool, pub locked: bool }
```

An enum cannot be in an invalid combination, so nobody has to check:

```blood
@derive(Copy) pub enum Door { Open, Closed, Locked }
```

## Naming vocabulary and suffixes

Reuse the standard library's words so every name tells callers what a call does. The naming guide's first example is removal. With `["Ada", "Bo", "Cam", "Dee"]` and `i = 1`:

```blood
let gone = names.remove(i)?
```

That leaves Ada, Cam, Dee. With the same four names:

```blood
let gone = names.swap_remove(i)?
```

Now you have Ada, Dee, Cam. Both return Bo. `remove` shifts later names up; `swap_remove` fills the gap with the last. The longer name signals the lost order.

Do not repeat the namespace. Name it `parse_row`, not `parse_csv_row`, because callers already write `csv.parse_row`. Omit `_exn`, `io_`, and `_async`; `fails` and `needs` show those effects. Use `snake_case` for files, functions, and fields, `UpperCamel` for types and variants, `kebab-case` for app folders and app package names, and `*_tests.blood` for test files.

| Form | Promise and example |
|---|---|
| `as_*` | Reads the same data another way: a view, or an `Option` from a tagged value (`json.as_i64()`). Borrows only, with no `to_*` twin; chain `.to_owned()` to copy. |
| `to_*` | Borrows and returns an owned value (`buf.to_str()?` copies bytes). |
| `into_*` | Consumes the receiver and reuses storage (`buf.into_str()?`). |
| `from_*` | Constructs or validates from typed inputs (`from_raw` pairs with `.raw()` or `into_raw` by `move`). |
| `clone`, `cloned`, `to_owned` | Exact-type copy, own the inner view of `Option<view T>`, own a `view T`. |

`to_*`, `into_*`, and `from_*` may declare `fails`; never add `try_from_*` for validation. A failed consuming conversion must dispose of ownership or return a `Result` holding the input.

Mutation and lifecycle words carry meaning too:

- `xs.sort()` edits in place. To keep the original, run `let ranked = xs.clone()`, then `ranked.sort()`. The current exception is `s.trim()`, which returns an owned copy.
- `with_*` borrows a `Copy` receiver and consumes an owning one. `Vec.with_capacity` is a constructor, not a configuration step. Getters are bare nouns such as `timeout()`.
- `take()` empties a slot, `pop()` shortens, and `remove(k)` removes an element. Builders end with `finish`.
- Most `close` calls consume the handle (`grpc.Channel.close(move ch)`); `std.sync.Channel.close(ch)` borrows so live sinks get `Closed` while the owner drains buffered items.

Lookup, failure, and predicates follow the same vocabulary. `m.get(k)` fails `NotFound` and clones on a hit; `m.get_view(k)` and `m.get_cloned(k)` return `Option`. Reserve `try_*` for immediate non-blocking or non-growing calls (`try_with`, `try_send`, `Vec.try_push`). Questions use `contains(x)`, `has_body()`, `is_open()`, and `is_empty()`; `len()` counts elements and `capacity()` names reserved slots (the target spelling; `Vec.cap()` and `Bytes.cap()` remain today).

Spell out nouns: `Error`, `Options`, `Config`, and `Context`, never `Opts`, `Cfg`, or `Ctx`. Put ambient capabilities in `needs` instead of hiding them in a `Context`. When a package is one service, keep the exact noun (`tls.Tls`, `gpu.Gpu`, `blas.Blas`), like `image.Image`, instead of `*.Provider`, `*.Backend`, or `*Service`; use a role noun only when it is more specific (`http.Client`, `sql.Db`, `lua.Host`). Use `Owner.Companion` for one type's helpers (`Record.Kind`, `Client.Request`). Package errors stay bare (`sql.Error`, never `*Err`), and shared-field errors use `kind: Error.Kind`. Layers are named `Service.Impl`, such as `std.sys.Net.Live`, `std.sys.Dns.Memory`, or `std.sys.Clock.Fixed`; single-primary-service and dedicated backend packages may use a flat `Impl` (`tls.Unaudited`, `blas.cblas.Live`).

Put representation before encoding. `std.bytes.load_u32_le` is `load` (verb), `u32` (representation), and `_le` (little-endian encoding). `into_*` consumes the receiver and reuses storage; `_into` writes into a destination you pass. Long names follow the order `[try_] verb [_selector] [_object] [_representation] [_encoding] [_position] [_strategy] [_safety] [_mode]`, as in `read_u32_le_into`, `as_bytes_mut`, `get_header_unchecked_mut`, and `try_read_u32_be_into`. To enforce public naming on non-test paths, set `{"lexicon": true}` in a root `blood-lint.json` and run `blood lint`.

## Visibility, fluent configuration, and build DSLs

Bare items are public today, but write the intent explicitly: mark exports and exported fields `pub`, and hidden items and fields `priv`. Sibling files in the same package and namespace can call a private free function by its short name; a private method stays in its file.

```blood title="src/cart.blood"
namespace cart

pub struct Line {
    pub sku: str
    pub qty: u64
}

/// Total price of `lines` in cents; an empty list totals 0.
pub fn total(lines: Vec<Line>) -> u64 {
    let sum: u64 = 0
    for line in lines { sum += line_subtotal(line) }
    sum
}

priv fn line_subtotal(line: Line) -> u64 { line.qty * 10 }
```

`Line` and its fields are public so other packages can build values; `line_subtotal` is private and can move between sibling files in `cart` without changing callers. Check callers before removing `priv`, because lookup rules can change.

A fluent configuration step such as `with_confidence` returns a configured `Self`. A `Copy` receiver borrows so the base stays reusable; an owning receiver takes `move`:

```blood
let base = std.perf.stats.VerdictConfig.default()
let ship = base.with_confidence(990).with_min_effect(30)
```

When you change one field, use struct update syntax instead of a chain:

```blood
let ship = std.perf.stats.VerdictConfig { min_effect_permille: 50, ..base }
```

Build DSLs are ordinary functions. Pass the builder first, either as the receiver or as the first argument; put options next and the callback last:

```blood
ui.kit.card_toned(mut v, "account", .Elevated, theme) { v =>
    ui.kit.section_heading(mut v, "title", "Account", theme)
    v.text("name", name, ui.StyleId.none())
}
```

Single-item helpers and value records omit the callback. Callers use scoped blocks. Primitive `open_*` groups require an immediate `defer v.end(move g)` and a direct `body(mut v)`; when `v.begin_memo(...)` returns `.Some(g)`, close it with `v.end_memo(move g)`.

## Package, folder, and file layout

`Package { name: "ui.desktop" }` in `pkg/ui/desktop` matches `namespace ui.desktop` and the folder. Internal subfolders keep the parent namespace without a manifest. Nest dot-chained package names when they clarify call sites, avoid grab-bag names such as `util.*`, `misc.*`, and `common.*`, and give each leaf its own `package.blood` at a capability, FFI, optional-dependency, architecture, or format/codec/driver boundary.

```text title="Repository layout"
pkg/
  ui/
    package.blood          // name: "ui"
    desktop/
      package.blood        // name: "ui.desktop"
    tokens/
      package.blood        // name: "ui.tokens"
  csv/
    package.blood          // name: "csv"
    csv.blood
    csv_tests.blood
apps/
  bgrep/
    package.blood          // name: "bgrep"
```

Fold three or more `x_*` files into `x/`. Do not create `util/`, `misc/`, `helpers/`, `common/`, or `foo/foo.blood`. Split files when a file mixes concepts or a hotspot becomes hard to maintain, not to hit a line count. Tests use `*_tests.blood` in `Batch "tests"`; app folders and app package names use kebab-case. For the manifest fields and namespace resolution rules, see [packages, dependencies, and workspaces](packages-dependencies-workspaces.html) and [files, namespaces, and visibility](files-namespaces-visibility.html).

## Tests, comments, and kernel notes

Test titles are sentences that state the fact being checked, and each test checks one fact with real data and defaults before literals:

```blood title="src/cart_tests.blood"
namespace cart

test "total multiplies quantity by the unit price" {
    let lines: Vec<Line> = [Line { sku: "A", qty: 2 }]
    assert total(lines) == 20
}
```

The sibling file shares the package and namespace, so it calls `total` and `Line` by short name without an import. Prefer one `assert` per fact; when a check needs a label and both values, `std.test.assert_eq(label, got, want)` prints them. See [unit tests, asserts, and dbg](unit-tests-asserts-dbg.html) for the runner and flags.

Use `///` only for contracts the signature does not already carry: an invariant, unit, range, ownership rule, or ordering guarantee. Keep `//` comments inside items across write-back. Line comments only; `//` and `///` are supported, `/* */` is refused. One statement per line, and an empty block is `{}`.

When a hand-tuned technique obscures the operation in a dedicated file, add exactly three `//` lines after any license and above `namespace`:

```text
// Kernel: unescape_into uses SIMD to copy runs of non-quote bytes at once.
// Reference: pkg/csv/csv_tests.blood#ref_unescape
// Test: pkg/csv/csv_tests.blood#SIMD unescape_into matches scalar reference across short fields, lone quotes, and high bytes
```

`Kernel` names the operation and technique, `Reference` gives the scalar implementation as `path#symbol`, and `Test` gives the exact test title comparing both on the same inputs.

:::tip Run the linter before a rewrite or review

`blood lint` checks soundness, style, and dead code. Optional rules live in a root `blood-lint.json`; `{"lexicon": true}` enables public-item naming rules on non-test paths, and `blood lint --help` lists the rest. Treat lint failures as defects, not noise.

:::

:::exercise Rewrite a loop and tighten the names

Rewrite this fragment with plain `let`, a comprehension, and predicate naming. The field `enabled` is a boolean state:

```blood
let results: Vec<str> = Vec.new<str>()
for i in 0..items.len() {
    let item = items[i]
    if item.enabled == true {
        results.push(item.title.clone())
    }
}
```

:::answer Show the rewrite

```blood
let results = [item.title.clone() for item in items if item.is_enabled]
```

The binder type and generic arguments are inferred, and the comprehension states the filter and copy in one expression. Rename the boolean field from `enabled` to `is_enabled` so the question reads as a question, and keep `.clone()` because each `title` belongs to the new list. Values that are only read can stay borrowed instead (`item.title` in a loop that does not store them).
:::

:::
## What comes next

You now have the idioms, naming vocabulary, visibility rules, DSL conventions, and file layout that make Blood code predictable. Next, keep the reference pages close: [glossary and upgrade notes](glossary-upgrade-notes.html) for canonical vocabulary and pre-alpha caveats, and [syntax quick reference](syntax-quick-reference.html) for the compact grammar. For a performance pass that follows the same discipline, continue with [performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html), then apply these conventions in the [command-line capstone](capstone-cli.html).
