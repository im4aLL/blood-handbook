`Option<T>` and `Result<T, E>` are ordinary enums in the prelude, kept as data rather than a control-flow operator. Use `Option` when absence is a normal value, such as a field, a lookup result, or the next item from a cursor. Use `Result` when an outcome has to be stored, returned, or passed around as a value. When a function only needs to fail, Blood's `fails { E }` row with `?` is usually shorter and keeps the error unwrapped. This lesson shows both direct enum matching and the standard methods, so you can build fallible code without reaching for exceptions or sentinel values.

`Option<T>` has two variants: `None` and `Some { value: T }`, written `.None` and `.Some(x)` when the type is known. `Result<T, E>` has `Ok { value: T }` and `Err { error: E }`, written `.Ok(x)` and `.Err(e)`. Both enums are in `@prelude`, so no `std.` prefix is needed.

## Option: a value that may be missing

Construct an `Option` with a dot variant when the slot tells the compiler the type, or qualify the enum when it does not:

```blood
let present: Option<u64> = .Some(42)
let absent: Option<u64> = .None

fn none_of<T>() -> Option<T> {
    .None
}
```

The two checks are `is_some()` and `is_none()`. For control flow, `if x is .Some(v)` binds the payload, and `let .Some(v) = x else { ... }` binds it on the success path and requires the `else` block to diverge with `return`, `fail`, `break`, or `continue`:

```blood
pub fn first_even(values: [u64]) -> Option<u64> {
    for value in values {
        if value % 2 == 0 { return .Some(value) }
    }
    .None
}

pub fn even_or_zero(values: [u64]) -> u64 {
    let .Some(n) = first_even(values) else { return 0 }
    n
}
```

The standard Option methods are small, and most take the option by `move` only when they hand the payload back:

| Call | Result | Notes |
|---|---|---|
| `o.is_some()` / `o.is_none()` | `bool` | Borrows the option |
| `o.unwrap_or(move fallback)` | `T` | Returns the payload or the fallback |
| `o.unwrap_or_else(f)` | `T` | Builds the fallback lazily from a `() -> T` closure |
| `o.get()` | `T fails { NotFound }` | Moves the payload out, or fails |
| `o.take()` | `Option<T>` | Replaces `o` with `.None` and returns the old value |
| `o.map({ move x => ... })` | `Option<U> fails E` | Transforms `Some`, leaves `None` untouched |
| `o.map_or(move default, { move x => ... })` | `U fails E` | Transforms or returns a default |
| `o.filter({ x => ... })` | `Option<T> fails E` | Keeps `Some` only when the test passes |
| `o.and_then({ move x => ... })` | `Option<U> fails E` | Chains a second Option-returning step |
| `o.ok_or(move error)` | `Result<T, E>` | Turns `None` into `Err(error)` |
| `o.cloned()` | `Option<T>` | Copies `Option<view T>` into owned values |

A closure passed to `map`, `filter`, `and_then`, or `map_or` may use `?` and `fail`; the call then carries a `fails E` row that you handle at the call site. Closures for `map`, `map_or`, and `and_then` take the payload by `move`, so write the `move` binder explicitly:

```blood
fn parse_count(raw: Option<str>) -> u64 {
    raw.map({ move s: str => std.num.parse_u64(s)? * 2 }) ?? 0
}

test "option map forwards failure and defaults" {
    assert parse_count(.Some("21")) == 42
    assert parse_count(.Some("0")) == 0
    assert parse_count(.None) == 0
}
```

## Result: an outcome kept as data

`Result` is the right shape when both success and failure are values. Its methods mirror `Option`:

- `is_ok()` and `is_err()` test the tag without moving the result.
- `ok()` consumes the result and returns `Option<T>`, dropping the error; `err()` consumes it and returns `Option<E>`, dropping the value. Both are built for "the other variant is not an error".
- `map` transforms `Ok`, `map_err` transforms `Err`, and `and_then` chains a step that returns another `Result`.
- `unwrap_or` returns the payload or a fallback; `unwrap_or_else` builds the fallback from the error.
- `value()` clones the `Ok` payload or fails `NotFound`; `error()` clones the `Err` payload or fails `NotFound`.

`Result` keeps the failure type in the value, so handling a missing key is explicit instead of depending on a failure row:

```blood
pub fn require_found(value: Option<u64>) -> Result<u64, str> {
    value.ok_or("missing")
}

test "result holds either side as data" {
    let good: Result<u64, str> = .Ok(12)
    let bad: Result<u64, str> = .Err("bad")
    assert good.is_ok() && !good.is_err()
    assert good.ok() == .Some(12)
    assert bad.err() == .Some("bad")

    let missing: Result<u64, str> = .Err("bad")
    assert missing.ok() == .None
    assert require_found(.Some(7)) == .Ok(7)
    assert require_found(.None) == .Err("missing")
}
```

Remember that `ok()` and `err()` move the result. Bind two copies or call the consuming method once.

## Propagating with ? and defaulting with ??

`?` passes a failure to the caller. On a `Result<T, E>`, it returns `.Err(e)` from a `Result`-returning function with the same error type; in a function with a `fails { E }` row or a `try` block, it raises `e` instead. On an `Option`, `?` returns `.None` early, and is allowed only in an `Option`-returning function.

```blood
@derive(Copy, Eq, Show)
pub struct TooBig { pub n: u64 }

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}

pub fn even_checked(values: Vec<u64>, i: u64) -> u64 fails { std.NotFound, TooBig } {
    let n: u64 = values.get(i)?
    checked(n)?
}
```

`??` supplies a default for `.None` and for a failing call, and it is right-associative. A `fails { A, B }` call defaulted with `??` drops every failure it can raise, not only one named type. A plain `Result` value is data, not an arrow-failing call: `??` refuses it, so convert with `.ok()` or match it.

```blood
pub fn checked_or_100(n: u64) -> u64 {
    checked(n) ?? 100
}
```

`try` turns failures into `Result` values. `try f()` wraps one direct call; `try { ... }` catches failures inside a braced expression. Without a `catch`, `try { ... }` returns `Result<T, E>` when the expected type is a `Result`, and if the expected type is `Option<T>`, the same expression answers `.Some(value)` on success and `.None` on failure.

```blood
pub fn checked_result(n: u64) -> Result<u64, TooBig> {
    try checked(n)
}
```

Because `try checked(n)` has `Result` as its expected type, the call's one failure type `TooBig` becomes the error side. If a call does not fail, the checker rejects `try` with `this call does not fail: drop the try`.

## Catching failures and combining Option with Result

`try { body } catch { ... }` handles named failures and returns a value. Each arm names an error variant or pattern; `|` joins alternatives with matching bindings, and you must cover every failure or finish with `_ => ?` (re-raise) or `_ => value` (default). Guards are allowed but must be pure and read-only: no assignment, mutation, move, `fail`, `defer`, or `needs` call.

```blood
pub struct Empty {}

pub fn pick(n: u64) -> u64 fails { TooBig, Empty } {
    if n == 0 {
        fail Empty {}
    } else if n > 100 {
        fail TooBig { n }
    } else {
        n
    }
}

pub fn pick_or_zero(n: u64) -> u64 fails { Empty } {
    try {
        pick(n)?
    } catch {
        TooBig { .. } => 0,
        _ => ?,
    }
}

test "catch handles one failure and re-raises the rest" {
    assert pick_or_zero(50) == 50
    assert pick_or_zero(200) == 0
    assert (pick_or_zero(0) catch { Empty {} => 7u64 }) == 7
}
```

The `SilentCatch` and `EmptyCatchSwallow` lint warnings fire when a catch-all drops a failure or when an arm returns `()` or `""` without comment. A catch for an error the body cannot raise is `unreachable_catch_arm`; delete it.

Option and Result convert through the standard methods. `Option.ok_or(e)` makes a `Result`; `Result.ok()` and `Result.err()` make an `Option`; `Option.get()?` fails `NotFound` when you want a propagating lookup; `Result.value()?` clones the success value or fails `NotFound`. This keeps the layer choice at the call site:

```blood
pub fn label_for(value: Option<u64>) -> Result<str, str> {
    match value {
        .Some(n) => .Ok("value $n"),
        .None => .Err("missing"),
    }
}

pub fn label_or_default(value: Option<u64>) -> str {
    label_for(value).ok() ?? "unknown"
}
```

## Standard error shapes and error patterns

`std` defines three small error structs used across the library. `NotFound` and `Malformed` are in `@prelude`; write `std.Overflow` qualified:

| Type | Shape | Where it appears |
|---|---|---|
| `std.NotFound` | Empty struct: `NotFound {}` | Lookups and searches such as `Vec.get`, `Vec.pop`, `Map.get`, `std.text.find` |
| `std.Malformed` | `Malformed { at: u64 }` | Parsers and decoders; `at` is the first bad byte offset, or the input length when input ends too soon |
| `std.Overflow` | Empty struct: `std.Overflow {}` | Checked arithmetic and numeric parsing that does not fit its type |

```blood
test "standard error shapes" {
    let bytes: [u8] = [0x61u8, 0xFFu8]
    let bad_at: u64 = try {
        let _ = std.text.from_utf8_slice(bytes)?
        99
    } catch {
        std.Malformed { at } => at,
    }
    assert bad_at == 1

    let value: u64 = try {
        std.num.parse_u64("80")?
    } catch {
        std.Malformed { .. } => 0,
        std.Overflow {} => 0,
    }
    assert value == 80
}
```

Error patterns compose the same way as any enum or struct pattern: destructure fields, match an enum variant by name, and join alternatives with `|` when they bind the same names. A trailing `e => ...` catches everything left; `"$e"` works when that is one error type with `Show`, while several remaining error types means `e` can only be re-raised with `fail e`, so match each type explicitly. Match the patterns you actually handle and let `_ => ?` preserve the rest.

:::trap `??` drops every failure
`checked(n) ?? 100` compiles even when `checked` can fail with several error types. If you need to distinguish one failure, write a `catch` with named arms instead of masking all failures with a default.
:::

:::exercise Missing vs failure
Write a function `half_of(values: Vec<u64>, i: u64) -> Result<u64, str>` that returns `.Err("odd")` when the item exists but is odd, `.Err("missing")` when the index is absent, and `.Ok(n / 2)` otherwise. Use `Vec.get_view` so a hit does not clone.

:::answer
```blood
pub fn half_of(values: Vec<u64>, i: u64) -> Result<u64, str> {
    let .Some(v) = values.get_view(i) else { return .Err("missing") }
    let n: u64 = v
    if n % 2 == 1 { return .Err("odd") }
    return .Ok(n / 2)
}

test "half_of distinguishes the two failures" {
    let values: Vec<u64> = [8, 9, 10]
    assert half_of(values, 0) == .Ok(4)
    assert half_of(values, 1) == .Err("odd")
    assert half_of(values, 9) == .Err("missing")
}
```

`get_view` returns `Option<view u64>`; the match copies the scalar into `n` because `u64` is `Copy`. The early returns choose the error string, and the tail expression builds `.Ok(...)`.
:::
:::

## What comes next

Next, [Collections: arrays, slices, Vec, Map, and Set](collections.html) applies these shapes to indexed access, where `get` fails `NotFound` while `get_view` and `get_cloned` answer `Option`. For the effect side of failures, including `?` rows and `defer`, read [Error handling with ?, ??, catch, and try](error-handling.html). You can see the same patterns in a complete program in [Capstone: Build a command-line app](capstone-cli.html).
