Compact Blood 0.0.27 lookup sheet covering syntax, types, ownership, effects, patterns, and common refusals. Pair with `blood guide language`, `ownership`, `effects`, `bytes`, and `naming`.

## Files, namespaces, and visibility

No imports; use dot paths (never `::`). Only `@prelude` names resolve bare (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`, `Shared`, `Mutex`, `Atomic`). Comments are `//` and `///` only (`/* */` is refused). Semicolons are optional.

| Declaration | Visibility |
|---|---|
| `pub` | Exported across files and packages |
| `priv` | File + bare name in same namespace/package |
| `priv fn T.f` | Own file only (even via `x.f()`) |
| Bare item/field | Public today; prefer explicit `pub`/`priv` |
| `priv` field | Reads inside package; writes/patterns/`mut` in type's namespace |

```blood title="src/shop_line.blood"
namespace shop.cart

pub struct Line { pub sku: str, pub qty: u64 = 1 }

@derive(Copy, Eq)
pub enum Status { Open, Paid { at: u64 } }

pub fn Line.total(l: Line) -> u64 { l.qty * 3 }
```

## Types, literals, and bindings

| Type | Notes |
|---|---|
| `u8`..`u64`, `i8`..`i64` | Fixed width; no `usize` |
| `f32`, `f64` | Never fuse; use `std.f32.fma` / `std.f64.fma` |
| `bool`, `str` | `str` is UTF-8, 24 bytes (23 inline) |
| `[T; N]`, `[T]` | Array & slice; auto-borrow from arrays, `str`, `Vec`, `Bytes` |
| `Vec<T>`, `Map<K, V>`, `Set<T>`, `Box<T>` | `Vec`: 24 B `{ ptr, len, cap }`; `Box`: 8 B |
| `Option<T>`, `Result<T, E>` | `.Some(v)`/`.None`, `.Ok(v)`/`.Err(e)` |
| `(A, B)`, `view T` | Tuple `.0`/`.1`; read-only borrow |
| `fn(T) -> R`, `A -> B`, `() -> R`, `(mut T) -> R` | Function ptr & closure types |

- Literals: `42`, `16_777_216`, `0xde`, `3.5`, `true`, `"hi"`, `'a'`, `b"AB\x00"` (`[u8; 3]`), `[]`. Use suffixes (`0u8`) to avoid `untyped_literal`.
- `let` is mutable (`let mut` is refused). `const NAME: u64 = 100`.
- No `as`: use `x.to_u64()`, `x.to_i64()`, `x.to_u8()`. Int-to-int wraps; float-to-int truncates/saturates (`NaN` -> `0`).
- Refinements: `type Percent = u64 where self <= 100` (traps) or `Percent.check(n) -> Option`.

```blood title="src/literals_tests.blood"
namespace demo

test "bindings and conversions" {
    let count: u64 = 0; count += 1
    let raw: [u8; 3] = b"AB\x00"
    assert count == 1 && ('?' - ' ') == 31u8 && raw.len() == 3
    assert (-4i64).to_u64() == std.u64.MAX - 3
}
```

## Operators, strings, and control flow

Precedence (tightest -> loosest, left-assoc except right-assoc `??`, `=`): `-x !x ~x`, `* / %`, `+ -`, `<< >>`, `&`, `^`, `|`, `< <= > >=`, `== !=`, `is`, `&&`, `||`, `??`, `=`.

- Implicit unsigned widening only on comparisons and shift counts (never arithmetic, bitwise, or signed ops).
- `+ - *`, unary `-`, `/ 0`, out-of-range shifts trap in dev and release. `@overflow(wrap)` wraps arithmetic and masks shifts (`/ 0` and `MIN / -1` still trap).
- Ranges: `0..n`, `1..=n`. `is` binds tighter than `??`: write `(a ?? .None) is .Some(_)`.
- Strings: `"$name"`, `"${user.name}"`, `$$` (literal `$`), `r"..."`/`r#".."#` (raw). No `+` on `str`; use `s.push(t)` or interpolation. Avoid `"$if"` (use `"${r#if}"`) and `"$_"`.

| Form | Syntax |
|---|---|
| Branch | `if cond { a } else { b }`, `if x is .Some(v) { v } else { 0 }` |
| While | `while cond { }`, `while step() is .Some(v) { }` |
| For | `for i in 0..n { }`, `for x in xs { }` (also `mut xs`, `move xs`) |
| For else | `let found = for x in xs { if x == want { break true } } else { false }` |
| Loop | `loop (i: u64 = 0, acc: u64 = 0) { if i > n { break acc } continue(i + 1, acc + i) }` |
| Match | `match x { .Some(v) if v > 0 => v, .Some(_) => 0, .None => 0 }` |

- `loop` must exit via `break`/`return` (`infinite_loop_without_type`); `continue(..)` passes all state. No guaranteed tail calls.
- `match` is exhaustive; `..` skips fields/payloads; no range or slice patterns. Guards must be pure/read-only. `is` takes one pattern (not tuples) and stays left of `&&`.

## Functions, ownership, and effects

```blood
fn f(x: T) -> U needs { S } fails { E }
fn checked(n: u64) -> u64 fails { TooBig } requires n > 0 ensures { r => r > 0 }
```

- `requires` traps `requires_violation` (caller); `ensures` traps `ensures_violation` (callee, skipped on `fail`). Free functions only.
- `fail .Bad { code: 42 }` / `fail .Bad(42)` infer the error type from `fails`.

| Param | Call site | Meaning |
|---|---|---|
| `x: T` | `f(x)` | Read borrow |
| `mut x: T` | `f(mut x)` | Exclusive borrow (dot receiver auto-`mut`) |
| `move x: T` | `f(move x)` | Takes ownership |
| `x: T` (`Copy`) | `f(x)` | Bitwise copy |

- `linear` types must be consumed once (`linear_not_consumed`); e.g. `Shared<T>`, `Fd`, `DirFd`, `Task<T, E>`, `kv.KvDb`.
- Views (`view T`, `s[a..b]`) do not keep buffers alive; `.to_owned()` / `.to_vec()` own a view; `.clone()` duplicates an owner.
- Closures: `xs.filter { x => x.ok }`, `retry() { refresh() }`. Capturing closures cannot be stored in `fn(T) -> R`. Parenthesize inside `if`/`while`/`match`/`for` headers.
- `defer` runs in reverse on structured exits (not traps); `errdefer` runs only on failure and cannot fail.
- `try f()` without `catch` yields `Result<T, E>`. Postfix `expr catch { .. }` wraps the operand like `try`.

```blood title="src/checked.blood"
namespace demo

@derive(Copy, Show)
struct TooBig { n: u64 }

fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}

pub fn main() -> u8 needs { std.sys.Stdio } {
    try { let _ = checked(200)?; 0 } catch { e => { std.sys.Stdio.eprintln("app: $e"); 1 } }
}
```

## Data modeling, generics, attributes, and tests

- Structs: defaults, shorthand (`Row { next, n: 0 }`), update (`Row { n: 6, ..old }`). Recursion needs `Vec` or `Box` (`Option` alone is not enough).
- Enums: recurse directly. Expressions require `.Some(x)` / `Option.Some(x)` (bare `Some(x)` is refused); `match`/`is`/`let ... else` accept bare, dot, or qualified.
- Labels after args fill one struct param: `list("ab", offset: 5)` = `list("ab", .{ offset: 5 })`.
- Generics: `<T>` on `fn`/`impl`/`trait` requires `Discard`; use `<T: ?Discard>` for linear types. Operator traits: `std.Eq`, `std.Ord` only. Never derive `Clone` or impl `std.Clone`/`Copy`/`Discard`/`Storable`/`Portable`/`Shareable`. No `dyn`, associated types, or generic trait methods.

```blood
pub trait Named { fn label(x: Self) -> str; }
pub fn greet<T: Named>(x: T) -> str { "hello, ${x.label()}" }
```

- Attributes: `@derive(Copy, Eq, Ord, Hash, Show, Default, std.Json, std.Draw, std.SoA, bind.Pack, cli.Command, abi.C, abi.Metal)`, `@inline`, `@overflow(wrap)`, `@budget(max_heap_allocs: 0)`, `@repr(C)`, `@align(N)`, `@ptr`, `@std.Json(omit_empty: true)`.
- Tests: `test "name" { assert cond }`, `@tag`, `@skip`, `@timeout(ms: 500)`, `@target(os: "macos")`, `(seed: u64)`, `(seed: u64, mut t: std.Tape)`.

## Common refusals and fixes

| Refusal / trap | Fix |
|---|---|
| `untyped_literal` | Annotate or suffix: `let x: u64 = 5`, `5u64` |
| `/* */`, `::`, `let mut`, `Some(x)` | `//`, dot paths, plain `let`, `.Some(x)`/`.None` |
| `syntax_error` near `region`, `recur`, `test` | `r#region`, `loop`/`continue`, rename |
| `loop_arity_mismatch`, `infinite_loop_without_type` | Pass all state to `continue(..)` and add `break`/`return` |
| `moved_read_param`, `region_escape_return` | Take `move`/clone; keep arena slices inside `provide { std.mem.Arena }` |
| `unreachable_catch_arm`, `unhandled_failure` | Drop dead arms; catch or add to `fails` |
| `service_wiring`, `missing_provider` | Declare `needs { .. }` on helpers; `provide` at root |
| Unseeded `Map`, `Set`, `OrderedMap` | Use `std.SecureMap<K, V>` for untrusted keys |
| Recursive enum `match` clones tails | Use `Box<T>` with `.take()` or a `Vec` arena |

:::exercise Predict the refusals
What does Blood refuse in: `let mut x: u64 = 0`, `let s = "a" + "b"`, `match opt { Some(v) => v, None => 0 }`, and `fn f() { loop { continue() } }`?

:::answer Show the answers
`let mut` is refused (plain `let` is mutable). No `+` on `str` (use `"$a$b"` or `s.push`). Bare `Some(v)` in an expression is `unbound_name` (use `.Some(v)` or `Option.Some(v)`). `loop` without exit fails `infinite_loop_without_type` (add `break`/`return` or use `while true`).
:::
:::

See [files, namespaces, and visibility](files-namespaces-visibility.html), [values, types, and variables](values-types-variables.html), [functions, methods, and closures](functions-methods-closures.html), [standard library cheat sheet](std-cheat-sheet.html), [diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html), [the capstones](../index.html#capstones), and [the curriculum](../index.html#curriculum).
