This page compresses the Blood 0.0.27 language into lookup form: declaration syntax, types, ownership modes, effects, patterns, attributes, and the traps that produce most refusals. Use it beside `blood guide language`, `blood guide ownership`, `blood guide effects`, `blood guide bytes`, and `blood guide naming`, which remain the long-form cards.

Every signature here was checked against the compiler guides and `std` source in the repository. Blood is pre-alpha, so treat this as the 0.0.27 snapshot rather than a permanent contract.

## Files, namespaces, and visibility

Each `.blood` file belongs to one package. `namespace a.b` applies from that line to the next `namespace` or the end of the file. There are no imports: reach another package or namespace with a qualified dot path (`p.thing`), and only `@prelude` items resolve bare (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`, `Shared`, `Mutex`, `Atomic`). Comments are `//` and `///` only; `/* */` is refused. Semicolons are optional, and canonical code omits them. Dot paths, never `::`.

| Declaration | Meaning |
|---|---|
| `pub` on an item or field | Exported; other files and packages may use it |
| `priv` on an item | Visible to its file and, by bare name, to other files of its namespace and package |
| `priv fn T.f` | Companion function visible only in its own file, even through `x.f()` |
| Bare item or field | Public today; the planned rule makes bare items package-private, so write `pub` or `priv` |
| `priv` field | Readable only inside its package; construction, updates, patterns, writes, and `mut` borrows stay in the type's namespace |

```blood title="src/shop_line.blood"
namespace shop.cart

/// A line item.
pub struct Line {
    pub sku: str
    pub qty: u64 = 1
}

@derive(Copy, Eq)
pub enum Status {
    Open
    Paid { at: u64 }
}

pub fn Line.total(l: Line) -> u64 { l.qty * 3 }
```

A `T.f` whose first parameter is `T` is a method, called `l.total()`. Constructors are named `T.new`, `T.from_*`, `T.with_*`, and resources open with `T.open`.

## Types, literals, and variables

| Type | Notes |
|---|---|
| `u8`, `u16`, `u32`, `u64`, `i8`, `i16`, `i32`, `i64` | Fixed width; there is no `usize` |
| `f32`, `f64` | `*` and `+` never fuse; call `std.f32.fma` or `std.f64.fma` for one rounding |
| `bool`, `str` | `str` is UTF-8 and occupies 24 bytes, with up to 23 bytes inline |
| `[T; N]`, `[T]` | Fixed array and borrowed slice; auto-borrow from arrays, `str`, `Vec<T>`, `Bytes` to `[T]`/`[u8]` params |
| `Vec<T>`, `Map<K, V>`, `Set<T>`, `Box<T>` | `Vec` wraps a 24-byte `{ ptr, len, cap }` on 64-bit hosts; `Box<T>` is 8 bytes |
| `Option<T>`, `Result<T, E>` | Prelude enums built from `.Some(v)`/`.None` and `.Ok(v)`/`.Err(e)` |
| `(A, B)`, `view T` | Tuple with `.0`/`.1`; `view T` is a read-only borrow |
| `fn(T) -> R`, `A -> B`, `() -> R`, `(mut T) -> R` | Stored function pointer and closure types; see Functions |

Literals: `42`, `16_777_216`, `0xde`, `3.5`, `true`, `"hi"`, `'a'`, `'\n'`, `b"AB\x00"` (fixed `[u8; 3]`), `[]` (empty typed `Vec`, `Map`, or `Set`). `const NAME: u64 = 100` declares a constant. Use a suffix such as `0u8` only when context does not fix the type; an untyped literal is refused with `untyped_literal`.

`let` is mutable by default; `let mut` is old syntax and refused. There is no `as`: write `x.to_u64()`, `x.to_i64()`, `x.to_u8()`, and so on. Integer-to-integer conversions wrap the low bits; float-to-int conversions truncate and saturate, with `NaN` becoming 0. Clamp first with `std.num.clamp` when the range matters. A refinement type validates at construction: `type Percent = u64 where self <= 100` traps on violation, while `Percent.check(n)` answers `Option`.

```blood title="src/literals_tests.blood"
namespace demo

test "bindings and conversions" {
    let count: u64 = 0
    count += 1
    let gap: u8 = '?' - ' '
    let raw: [u8; 3] = b"AB\x00"
    assert count == 1 && gap == 31 && raw.len() == 3
    assert (-4i64).to_u64() == std.u64.MAX - 3
    assert std.num.clamp<u64>(120, 0, 100) == 100
}
```

## Operators, strings, and control flow

Precedence runs tightest to loosest, left-associative except right-associative `??` and `=`: `-x !x ~x`, `* / %`, `+ -`, `<< >>`, `&`, `^`, `|`, `< <= > >=`, `== !=`, `is`, `&&`, `||`, `??`, `=`. Binary operators normally require matching operand types. Two implicit widening rules apply to unsigned integers: comparisons zero-extend the narrower side, and shifts with an unsigned left operand zero-extend a narrower unsigned shift count. Arithmetic, bitwise operators, and signed operands do not widen. `/` truncates toward zero; `%` takes the sign of the left operand. `+ - *`, unary `-`, division by zero, and out-of-range shifts are checked in dev and release; `@overflow(wrap)` wraps arithmetic and masks shift counts, while `/ 0` and `MIN / -1` still trap.

Ranges are `0..n` (exclusive) and `1..=n` (inclusive). `is` binds tighter than `??`, so write `(a ?? .None) is .Some(_)`. A statement-leading `-` or `|` starts a new statement; put a space after the operator to continue a line.

Strings use interpolation inside double quotes: `"$name"` and `"${user.name}"`. `"$user.name"` is `$user` followed by the text `.name`; types need `Show`, and a derived one prints `Status.Open`. `$$` emits a dollar. Keywords cannot be interpolated (`"$if"` is refused; use `"${r#if}"`), and `"$_"` is refused. Raw strings (`r"..."`, `r#".."#`) are verbatim. Triple-quoted block strings still interpolate. There is no `+` on `str`: build text with `s.push(t)`, `std.text.push_u64(mut s, n)`, or an interpolation.

| Form | Syntax |
|---|---|
| Branch | `if cond { a } else { b }`, `if x is .Some(v) { v } else { 0 }` |
| While | `while cond { }`, `while step() is .Some(v) { }` |
| For | `for i in 0..n { }`, `for x in xs { }`, `for x in mut xs { }`, `for x in move xs { }` |
| For else | `let found = for x in xs { if x == want { break true } } else { false }` |
| Stateful loop | `loop (i: u64 = 0, acc: u64 = 0) { if i > n { break acc } continue(i + 1, acc + i) }` |
| Match | `match x { .Some(v) if v > 0 => v, .Some(_) => 0, .None => 0 }` |

`if` and `match` are expressions. A `break` value is the loop value; bare `break` and `return` yield `()`. A `loop` must exit through `break` or `return` (`infinite_loop_without_type`), and `continue(..)` passes all of its state. `for` walks ranges, arrays, slices, `Vec`s, and `std.Iter`s. For map entries, call `map.entries()` (clones), `map.keys_view()`, or `set.items_view()`. There is no guaranteed tail-call elimination; express unbounded dispatch with `loop` and `continue`.

Pattern matching: `match` is exhaustive. `Row { a, .. }` ignores remaining fields; `..` can also match a variant payload. There are no range or slice patterns. `is` takes a single pattern, not a tuple; `match (a, b) { (.Some(x), .Some(y)) => x + y, _ => 0 }` matches tuples. `let .Some(v) = x else { return }` unwraps with an else block. Guards (`pat if cond => ...`) must be pure and read-only: no assignment, mutation, move, `defer`, `fail`, or `needs` call. `if x is .Some(v) && cond` binds `v` in `cond`; keep `is` on the left of `&&`. `if mut ... is ...` is unsupported.

## Functions, ownership, and effects

```blood
fn f(x: T) -> U needs { S } fails { E }
fn checked(n: u64) -> u64 fails { TooBig } requires n > 0 ensures { r => r > 0 }
```

The return type comes before `needs` and `fails`. `needs { S }` names services or composite layers; `fails { E }` names error types (structs or enums satisfying `Discard`). `fail .Bad { code: 42 }` and `fail .Bad(42)` infer the type from the unique `fails` variant. `requires cond` and `ensures { r => cond }` are runtime contracts on free functions; they are unsupported on traits, impls, services, layers, and intrinsics. A failed `requires` traps with `requires_violation` blaming the caller; a failed `ensures` traps with `ensures_violation` blaming the callee and is skipped on `fail`.

| Param | Call site | Meaning |
|---|---|---|
| `x: T` | `f(x)` | Read borrow |
| `mut x: T` | `f(mut x)` | Exclusive borrow, may write; a dot receiver supplies `mut` automatically |
| `move x: T` | `f(move x)` | Takes ownership; `move s` is gone until reassigned |
| `x: T` with `@derive(Copy)` | `f(x)` | Bitwise copy; no move |

`let` bindings are owning locals and mutable. Params borrow by default. Sinks (`Vec.push`, `Map.insert`) store by `move`. A slice `s[a..b]` is a view, even as a `str`; return `view T` to lend, or `.clone()`/`.to_owned()`/`.to_vec()` to keep an owned value. `.to_owned()` owns what a `view str` or `view T` shows; `.to_vec()` owns a slice. `.clone()` duplicates an owner, and views do not keep buffers alive. A `view T` field keeps its lender live through the holder's move or clone. `linear` types must be consumed once (`linear_not_consumed`); other types are affine. `@derive(Copy)` types copy bitwise. `Shared<T>`, `std.os.Fd`, `DirFd`, `Task<T, E>`, and `kv.KvDb` are linear.

Closures go straight into calls: `xs.filter { x => x.ok }`, `{ (a: T, b: T) -> Ordering => b.n.cmp(a.n) }`, and zero-arg `retry() { refresh() }` or `schedule({ => refresh() })`. A capturing closure cannot be stored; only a function or a closure with no captures, `needs`, or `fails` can be a `fn(T) -> R` value. Closure types are right-associative `A -> B`, `() -> R`, `(A, B) -> R`, `(mut T) -> R`, `(move T) -> R`, with optional `from { .. }` then `fails E`. Inside an `if`, `while`, `match`, or `for` header, parenthesize a callback or call: `if (xs.any { x => x > 0 }) { ... }`.

Failures propagate with `?`, default with `??` (right-associative), and handle with `catch`:

```blood title="src/checked.blood"
namespace demo

@derive(Copy, Show)
struct TooBig { n: u64 }

fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}

fn use(x: u64) -> u64 {
    let a = try { checked(x)? } catch { TooBig { .. } => 100 }
    a + (checked(x) ?? 100)
}

pub fn main() -> u8 needs { std.sys.Stdio } {
    try { let _ = checked(200)?; 0 } catch { e => { std.sys.Stdio.eprintln("app: $e"); 1 } }
}
```

A `catch` must cover every failure the body can raise, or end with `_ => ?` or `_ => v`. Name an enum error's variant; join patterns across error types with `|`. Postfix `expr catch { .. }` on the same line wraps the whole operand like `try`, so bind arguments before the call when you want to catch only the outer failure. `try f()` or `try { .. }` without a `catch` turns one error type into `Result<T, E>`.

`defer action` runs in reverse order on fallthrough, `return`, `?`, `fail`, `break`, and `continue`; traps skip defers. `errdefer action` runs only on failure and cannot fail. A `defer` action may not jump out (`?` early return included). `main` returns `()` or a `u8` exit status: `pub fn main() -> u8`. Uncaught failures print `blood failure:` and exit 1; catch them to print a real message.

## Data modeling, attributes, and tests

Structs may declare defaults, be built with shorthand (`Row { next, n: 0 }`), and updated from another value with `Row { n: 6, ..old }` (moving non-`Copy` fields). Recursive structs use `Vec` or `Box`; a struct cannot contain itself inline, and wrapping the field in `Option` alone is not enough. Enums can recurse directly. Variant rules: tuple variants are `Shape.Pt(3, 4)` or `.Pt(3, 4)`; a sole named field sits at position 0 (`Option.Some(x)`, `.Ok(v)`, `.Err(e)`); multi-field variants use braces (`.Note { tag: "ok" }`); units are `.None`, `.Empty`. Bare `Some(x)` and `Ok(x)` are refused in expressions; write `.Some(x)` when the expected type is known, otherwise `Option.Some(x)`. In `match`, `is`, and `let ... else`, bare variants, leading-dot variants, and qualified variants all work. Labels after the normal arguments fill one struct parameter: `list("ab", offset: 5)` is `list("ab", .{ offset: 5 })`; a label never names a parameter.

Generics infer from arguments and the expected type; write `Vec.with_capacity<Line>(8)` only when nothing constrains them. Plain `<T>` on `fn`, `impl`, and `trait` requires `Discard` and rejects linear arguments; write `<T: ?Discard>` for linear values. Struct and enum headers have no implicit `Discard`; `<T: Discard>` opts in. `==`/`!=` dispatch through `std.Eq` and `< <= > >=` through `std.Ord`, the only operator traits. Arithmetic stays built in. `.clone()` is built in: never derive `Clone` and never write `impl std.Clone`, `std.Copy`, `std.Discard`, `std.Storable`, `std.Portable`, or `std.Shareable`. There is no `dyn`, no associated types, and no generic trait methods.

Traits look like:

```blood
pub trait Named { fn label(x: Self) -> str; }
pub fn greet<T: Named>(x: T) -> str { "hello, ${x.label()}" }
```

Attributes start with `@`. Common ones: `@derive(Copy, Eq, Ord, Hash, Show, Default, std.Json, std.Draw, std.SoA, bind.Pack, cli.Command, abi.C, abi.Metal)`; `@inline`, `@overflow(wrap)`, `@budget(max_heap_allocs: 0)`, `@repr(C)`, `@align(N)`, `@ptr`; per-field `@std.Json(omit_empty: true)`; test attributes `@tag("slow")`, `@skip("why")`, `@timeout(ms: 500)`, `@target(os: "macos")`. A `derive` writes impls from the type and a hand-written switch over the same enum drifts.

Tests are `test "what it checks" { assert cond }` beside the code or in a sibling `*_tests.blood` file. Each `assert` is one check. Tests may use `provide` and `?`; `(seed: u64)` runs seeds 0 through 7, and `(seed: u64, mut t: std.Tape)` draws generated input for shrinking.

Everyday signatures:

| Call | Signature |
|---|---|
| `s.len()`, `s.trim()`, `s.split(sep)` | `len() -> u64`, `trim() -> str` (owned), `split(str) -> Vec<str>` |
| `s.find(needle)` | `find(str) -> u64 fails { NotFound }` |
| `s.push(t)` | `mut s: str`, `push(str)` |
| `Vec.new<T>()`, `v.push(x)`, `v.pop()` | `pop() -> T fails { NotFound }` |
| `v.get_view(i)`, `v.get_cloned(i)`, `v.get(i)` | `Option<view T>`, `Option<T>`, `T fails { NotFound }` |
| `xs.sort()`, `xs.sort_by { a, b => ... }` | `sort()` in place; `sort_by((T, T) -> Ordering fails E) fails E` |
| `Map.new<K, V>()`, `m.insert(move k, move v)` | `insert(move K, move V)` |
| `m.get(k)`, `m.get_view(k)`, `m.lookup(k)` | `V fails { NotFound }`, `Option<view V>`, `Option<V>` |
| `std.os.args()` | `Vec<str> needs { std.sys.Env }`; arguments after the program name |
| `std.sys.Fs.read_text(path)` | `str fails { std.sys.IoError, std.Malformed }` in `needs { std.sys.Fs }` |
| `std.sys.Stdio.write_out(bytes)` | `[u8] fails { std.sys.IoError }` in `needs { std.sys.Stdio }` |
| `std.json.encode(x)`, `std.json.decode<T>(s)` | `T: std.Json`; decode fails `std.json.Bad` |

| Trap or refusal | Fix |
|---|---|
| `untyped_literal` | Annotate or suffix: `let x: u64 = 5`, `5u64` |
| `/* */`, `::`, `let mut`, `Some(x)` | Use `//`, dot paths, plain `let`, `.Some(x)`/`.None` |
| `syntax_error` near `region`, `recur`, `test` | They are keywords; write `r#region`, use `loop`/`continue`, rename the identifier |
| `loop_arity_mismatch`, `infinite_loop_without_type` | Pass all state to `continue(..)` and exit with `break` or `return` |
| `moved_read_param`, `region_escape_return` | Take `move` or clone; arena slices cannot leave `provide { std.mem.Arena }` |
| `unreachable_catch_arm`, `unhandled_failure` | Delete impossible arms; catch the failure or add it to `fails` |
| `service_wiring`, `missing_provider` | Declare `needs { .. }` on helpers and provide at the root |
| Unseeded `Map`, `Set`, `OrderedMap` | Use `std.SecureMap<K, V>` for untrusted keys |
| `match` on a recursive enum clones tails | Use `Box<T>` with `.take()` or a `Vec` index arena |

:::exercise Predict the refusals

Explain what Blood refuses in each line: `let mut x: u64 = 0`, `let s = "a" + "b"`, `match opt { Some(v) => v, None => 0 }`, and `fn f() { loop { continue() } }`.

:::answer Show the answers

`let mut` is old syntax because `let` is already mutable. `+` does not apply to `str`; use `"$a$b"` or `s.push(t)`. Bare `Some(v)` in an expression is `unbound_name`; write `.Some(v)` when the type is known, or `Option.Some(v)`. The `loop` only continues and never exits, so it fails `infinite_loop_without_type`; add a `break`/`return` or use `while true`.
:::
:::

## Related lessons

For deeper treatment, start with [files, namespaces, and visibility](files-namespaces-visibility.html), [values, types, and variables](values-types-variables.html), and [functions, methods, and closures](functions-methods-closures.html). Keep the [standard library cheat sheet](std-cheat-sheet.html) nearby for signatures, and use [diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html) when a refusal needs decoding. To see everything combined, continue to [the capstones](../index.html#capstones) or revisit [the curriculum](../index.html#curriculum).
