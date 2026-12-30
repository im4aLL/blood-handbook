`Option<T>` represents a value that may be missing; `Result<T, E>` keeps a success or error as data. When a function simply needs to fail, prefer `fails { E }` with `?` (see [Error handling](error-handling.html)).

## `Option<T>`

`Option<T>` has `.Some(x)` and `.None` (both in the prelude).

```blood
let port: Option<u64> = .Some(8080)
let empty: Option<u64> = .None

if port is .Some(p) {
    // use p
}

let p = port ?? 80                    // 8080
let { .Some(v) } = port else { return 0 } // or: let .Some(v) = port else { return 0 }
```

Common methods:

| Call | Result | Notes |
| --- | --- | --- |
| `o.is_some()` / `o.is_none()` | `bool` | Borrows `o` |
| `o.unwrap_or(move fallback)` | `T` | Returns value or fallback |
| `o.unwrap_or_else(f)` | `T` | Lazy fallback from `() -> T` |
| `o.get()` | `T fails { NotFound }` | Moves payload out, or fails |
| `o.take()` | `Option<T>` | Replaces `o` with `.None` and returns old value |
| `o.map({ move x => ... })` | `Option<U> fails E` | Transforms `Some` |
| `o.map_or(move d, { move x => ... })` | `U fails E` | Transforms or returns default |
| `o.filter({ x => ... })` | `Option<T> fails E` | Keeps `Some` if predicate is true |
| `o.and_then({ move x => ... })` | `Option<U> fails E` | Chains another `Option` step |
| `o.ok_or(move err)` | `Result<T, E>` | Converts `None` to `Err(err)` |
| `o.cloned()` | `Option<T>` | Turns `Option<view T>` into owned `Option<T>` |

Closures for `map`, `map_or`, and `and_then` take their payload by `move` and can use `?`:

```blood
let count = raw.map({ move s: str => std.num.parse_u64(s)? * 2 }) ?? 0
```

## `Result<T, E>`

`Result<T, E>` has `.Ok(v)` and `.Err(e)` (both in the prelude).

```blood
let ok: Result<u64, str> = .Ok(12)
let err: Result<u64, str> = .Err("bad")

let maybe_val = ok.ok()        // .Some(12) (moves ok)
let maybe_err = err.err()      // .Some("bad") (moves err)
let res = port.ok_or("missing") // Result<u64, str>
```

- `is_ok()` and `is_err()` check without moving.
- `map` transforms `Ok`, `map_err` transforms `Err`, `and_then` chains another `Result`.
- `unwrap_or` / `unwrap_or_else` provide fallbacks.
- `value()` / `error()` clone the payload or fail `NotFound`.

## `?`, `??`, and `try`

```blood
fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}

fn checked_result(n: u64) -> Result<u64, TooBig> {
    try checked(n)          // wraps a failing call into Result
}

let safe = checked(200) ?? 100   // 100 (drops all failures)
```

- `?` returns `.None` in an `Option` function, `.Err(e)` in a `Result` function, or raises `e` in a `fails` function / `try` block.
- `??` works on `Option` and `fails` calls (right-associative). It rejects plain `Result` values; call `.ok()` or `match` first.
- `try { ... }` returns `Result<T, E>` or `Option<T>` depending on the expected type. Calling `try` on a non-failing call is a compile error.

## `try ... catch`

```blood
let n = try {
    pick(input)?
} catch {
    TooBig { .. } => 0,
    _ => ?,                  // re-raise remaining failures
}
```

- Cover every failure or finish with `_ => ?` (re-raise) or `_ => value` (default).
- `SilentCatch` / `EmptyCatchSwallow` warn when errors are silently swallowed; unreachable arms fail with `unreachable_catch_arm`.
- Standard prelude/std errors: `std.NotFound` (`NotFound {}`), `std.Malformed { at: u64 }`, and `std.Overflow {}`.

:::trap `??` drops every failure
`checked(n) ?? 100` hides all error types a call can raise. Use `catch` with named arms when you need to handle specific failures differently.
:::

:::exercise Half of a value
Write `half_of(values: Vec<u64>, i: u64) -> Result<u64, str>` returning `.Err("missing")` if absent, `.Err("odd")` if odd, and `.Ok(n / 2)` otherwise. Use `Vec.get_view`.

:::answer Show the code
```blood
pub fn half_of(values: Vec<u64>, i: u64) -> Result<u64, str> {
    let .Some(v) = values.get_view(i) else { return .Err("missing") }
    let n: u64 = v
    if n % 2 == 1 { return .Err("odd") }
    .Ok(n / 2)
}

test "half_of" {
    let values: Vec<u64> = [8, 9, 10]
    assert half_of(values, 0) == .Ok(4)
    assert half_of(values, 1) == .Err("odd")
    assert half_of(values, 9) == .Err("missing")
}
```
:::
:::

## What comes next

Continue with [Collections](collections.html) or [Error handling with ?, ??, catch, and try](error-handling.html). See the [command-line capstone](capstone-cli.html) for a full program.
