Blood style encodes ownership, failures, and capabilities directly in names and signatures. Run `blood guide style` and `blood guide naming` for offline cards, or see [glossary and upgrade notes](glossary-upgrade-notes.html).

## Prefer and avoid

Use plain `let`, omit trailing semicolons and redundant types, keep `.clone()` explicit, and use comprehensions for filter-and-collect loops:

```blood
// Prefer comprehension over manual push loop
let names = [entry.name.clone() for entry in entries if entry.ok]
```

Model mutually exclusive states with enums rather than booleans:

```blood
// Avoid: open and locked can both be true
@derive(Copy) pub struct Door { pub open: bool, pub locked: bool }

// Prefer: invalid states cannot be represented
@derive(Copy) pub enum Door { Open, Closed, Locked }
```

| Prefer | Avoid |
|---|---|
| `let i: u64 = 0` and `i += 1` | `let mut i` |
| `loop (i: u64 = 0) { if at_end { break i } else { continue(i + 1) } }` | `recur(..)` |
| `.Some(x)`, `.None`, `.Ok(x)`, `.Err(e)` | `Option.Some { value: x }` |
| `f()?`, `f() ?? v`, `f() catch { E { .. } => v }` | `match (try f())` |
| `if x is .Some(v)` and `let .Some(v) = x else { return }` | two-arm `match` |
| `s.len()`, `v.len()`, `m.len()` | `s.len` |
| `get_view` / `get_cloned` | `v.get(i)?` when you want `Option` |
| `pub` on exports, `priv` on hidden items | bare new items |
| `@derive(Copy)` | `copy struct` |
| `provide { std.mem.Arena } { work() }` | `region { work() }` |
| `[]`, `Vec.filled(n, 0)`, `Map.new()` | `[0; n]` for `Vec`, repeated type args |
| `std.u64.MAX`, `fail .BadInput`, `Malformed { at: 0 }` | `u64::MAX`, `fail MyError.BadInput` |
| `for i in 0..n`, `1..=n`, guard `x if ...` | typed binder, range pattern |
| `xs.filter { x => x.ok }`, `A -> B` | pipe closure, `\|A\| -> B` |
| `std.sys.Stdio.write_out(s)?` in `Host` | `std.os.print` (raw FFI) |
| `pub fn main() -> u8` | `std.os.exit(1)` |
| `std.os.args()[0]` | `std.os.args()[1]` |

Use `match move x { ... }` to transfer ownership and `errdefer close(move h)` for failure cleanup.

## Naming vocabulary and suffixes

```blood
// ["Ada", "Bo", "Cam", "Dee"], i = 1
let gone = names.remove(i)?      // ["Ada", "Cam", "Dee"] (preserves order)
let gone = names.swap_remove(i)? // ["Ada", "Dee", "Cam"] (O(1), loses order)
```

| Form | Meaning |
|---|---|
| `as_*` | Borrows/views same data (`json.as_i64()`); no `to_*` twin |
| `to_*` | Borrows and allocates owned result (`buf.to_str()?`) |
| `into_*` | Consumes receiver and reuses storage (`buf.into_str()?`) |
| `from_*` | Constructs/validates from typed inputs (never `try_from_*`) |
| `clone` / `cloned` / `to_owned` | Exact copy / own `Option<view T>` / own `view T` |

- Case: `snake_case` files/functions/fields, `UpperCamel` types/variants, `kebab-case` app folders/packages, `*_tests.blood` test files.
- Omit namespace prefix (`csv.parse_row`, not `csv.parse_csv_row`) and `_exn`/`io_`/`_async` suffixes.
- Mutation: `sort()` edits in place (`s.trim()` currently returns a copy). `take()` empties, `pop()` shortens, `remove(k)` deletes, builders end with `finish`. Most `close` calls consume (`grpc.Channel.close(move ch)`); `std.sync.Channel.close(ch)` borrows.
- Lookup: `get(k)` fails `NotFound` and clones; `get_view`/`get_cloned` return `Option`. `try_*` is only for non-blocking/non-growing calls. Predicates: `contains`, `has_body`, `is_open`, `is_empty`, `len()`, `capacity()` (`Vec.cap()`/`Bytes.cap()` remain today).
- Spell out `Error`, `Options`, `Config`, `Context`. Put capabilities in `needs`. Single-service packages use the noun (`tls.Tls`, `gpu.Gpu`, `blas.Blas`); layers use `Service.Impl` (`std.sys.Net.Live`, `std.sys.Clock.Fixed`).
- Representation before encoding: `[try_] verb [_selector] [_object] [_representation] [_encoding] [_position] [_strategy] [_safety] [_mode]` (e.g. `read_u32_le_into`).

## Visibility, fluent config, and build DSLs

```blood
namespace cart

pub struct Line { pub sku: str, pub qty: u64 }

/// Total price of `lines` in cents.
pub fn total(lines: Vec<Line>) -> u64 {
    let sum: u64 = 0
    for line in lines { sum += line_subtotal(line) }
    sum
}

priv fn line_subtotal(line: Line) -> u64 { line.qty * 10 } // visible to sibling files
```

```blood
let base = std.perf.stats.VerdictConfig.default()
let ship = base.with_confidence(990).with_min_effect(30) // fluent chain
let one = std.perf.stats.VerdictConfig { min_effect_permille: 50, ..base } // single field update
```

Build DSLs put the builder first, options next, callback last:

```blood
ui.kit.card_toned(mut v, "account", .Elevated, theme) { v =>
    ui.kit.section_heading(mut v, "title", "Account", theme)
    v.text("name", name, ui.StyleId.none())
}
```

Primitive `open_*` calls require immediate `defer v.end(move g)` and direct `body(mut v)`. Pair `begin_memo` `.Some(g)` with `v.end_memo(move g)`.

## Package layout, tests, and comments

```text title="Repository layout"
pkg/
  ui/
    package.blood          // name: "ui"
    desktop/package.blood  // name: "ui.desktop"
  csv/
    package.blood          // name: "csv"
    csv.blood
    csv_tests.blood
apps/
  bgrep/package.blood      // name: "bgrep"
```

- Fold 3+ `x_*` files into `x/`. Avoid `util/`, `misc/`, `helpers/`, `common/`, and `foo/foo.blood`.
- See [packages, dependencies, and workspaces](packages-dependencies-workspaces.html) and [files, namespaces, and visibility](files-namespaces-visibility.html).
- Test titles are sentences stating one fact (`std.test.assert_eq(label, got, want)` when comparing values; see [unit tests, asserts, and dbg](unit-tests-asserts-dbg.html)).
- Line comments only (`//`, `///`); `/* */` is refused. Use `///` only for contracts not in the signature.
- Dedicated hand-tuned kernel files add three lines above `namespace`: `// Kernel: ...`, `// Reference: path#symbol`, `// Test: path#exact test title`.

:::tip Run the linter before review
`blood lint` checks soundness, style, and dead code. Enable public-item naming rules with `{"lexicon": true}` in `blood-lint.json`.
:::

:::exercise Rewrite a loop and tighten the names

Rewrite with plain `let`, a comprehension, and predicate naming:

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
Infer the types, use a comprehension, rename `enabled` to `is_enabled`, and keep `.clone()` for ownership.
:::
:::

## What comes next

Keep [glossary and upgrade notes](glossary-upgrade-notes.html) and [syntax quick reference](syntax-quick-reference.html) handy, or continue to [performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html) and the [command-line capstone](capstone-cli.html).
