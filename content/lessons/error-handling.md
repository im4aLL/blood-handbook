Blood treats errors as typed values declared in a function's `fails` row. There are no untyped exceptions and no implicit error conversions.

## Declaring and raising failures

```blood
@derive(Copy, Eq, Show)
pub enum ParseError {
    Empty
    TooBig { n: u64 }
}

pub fn parse_limit(raw: str) -> u64 fails { ParseError } {
    if raw.trim().len() == 0 { fail .Empty }
    let n = std.num.parse_u64(raw.trim()) catch {
        std.Malformed { .. } => fail .Empty,
        std.Overflow {} => fail .TooBig { n: 0 },
    }
    if n > 1000 { fail .TooBig { n } }
    n
}
```

- `fails { ... }` lists error **types** (structs or enums satisfying `Discard`), not variants.
- `str` and primitives cannot be used in `fails` (`invalid_error_type`).
- Unlisted `fail` is `undeclared_failure`; an unhandled failing call is `unhandled_failure`.

## Propagating (`?`), defaulting (`??`), and `try`

```blood
fn sum_checked(a: u64, b: u64) -> u64 fails { TooBig } {
    let x = checked(a)?
    let y = checked(b)?
    x + y
}

let as_result: Result<u64, TooBig> = try checked(50)
let with_default = checked(200) ?? 50
let mode = std.sys.Env.var("MODE") ?? "dev"
```

- `?` forwards `.Err(e)` in a `Result` function, `.None` in an `Option` function, or raises `e` in a `fails` function / `try` block / test.
- `??` is right-associative and drops **every** failure a call can raise. Use `catch` when errors need different handling.
- `try f()` on a non-failing call is a compile error.

## Catching failures

```blood
let n = try {
    choose(input)?
} catch {
    Low { code } | High { code } => code,   // join matching bindings
}

fn lenient(n: u64) -> u64 fails { High } {
    try {
        choose(n)?
    } catch {
        Low { .. } => 0,
        _ => ?,                             // re-raise remaining failures
    }
}
```

- Postfix `expr catch { ... }` wraps the whole operand (`checked(200) catch { TooBig { n } => n }`). Bind arguments first if you only want to catch the outer call.
- A trailing `e => ...` can format `"$e"` only when one `Show` error type remains; with multiple remaining types, only `fail e` works.
- Catch guards must be pure and read-only (`invalid_pattern_guard`).
- Arms for unreachable errors fail with `unreachable_catch_arm`. `SilentCatch` and `EmptyCatchSwallow` warn on silent swallowing.

## Mapping between error layers

Blood never converts errors implicitly. Catch lower-level errors and raise your own:

```blood
pub fn load_port(path: str) -> u16 needs { std.sys.Fs } fails { ConfigError } {
    let text = std.sys.Fs.read_text(path) catch {
        std.sys.IoError { .. } | std.Malformed { .. } => fail .ReadFailed,
    }
    let n = std.num.parse_u64(text.trim()) catch {
        std.Malformed { .. } | std.Overflow {} => fail .BadPort { line: 0 },
    }
    if n > 65535 { fail .BadPort { line: 0 } }
    n.to_u16()
}
```

You can also skip wrapping and expose the lower error types directly in `fails { ... }`.

## Failures vs traps

| | Failure | Trap |
| --- | --- | --- |
| Declared in | `fails { E }`, `Result<T, E>`, `Option<T>` | Not declared |
| Raised by | `fail`, `?`, failing std calls | Bounds, overflow, div-by-zero, `assert` |
| Catchable? | Yes (`catch`, `??`, `try`) | No |
| Cleanup | `defer` / `errdefer` run | Skipped |
| Exit code | `1` (`blood failure: <Type>`) | `101` |
| Example | `v.get(i)?` fails `NotFound` | `v[i]` traps `bounds_check` |

Standard error types: `std.NotFound` (`NotFound {}`), `std.Malformed { at: u64 }`, `std.Overflow {}`, and `std.sys.IoError { kind, path }` (with `IoKind` such as `.NotFound`, `.Denied`, `.Exists`, `.IsDir`, `.BrokenPipe`).

:::tip Catch only what you can handle
Use named arms for errors you recover from and `_ => ?` for the rest. This keeps `fails` rows honest and avoids `SilentCatch` warnings.
:::

:::exercise Wrap parse failures
Write `parse_count(raw: str) -> u64 fails { CountError }` (`Empty` and `BadNumber { at: u64 }`). Trim `raw`, fail `.Empty` if empty, parse with `std.num.parse_u64`, map `Malformed { at }` to `.BadNumber { at }`, and map `Overflow {}` to `.BadNumber { at: raw.len() }`.

:::answer Show the code
```blood
@derive(Copy, Eq, Show)
pub enum CountError {
    Empty
    BadNumber { at: u64 }
}

pub fn parse_count(raw: str) -> u64 fails { CountError } {
    let s = raw.trim()
    if s.len() == 0 { fail .Empty }
    try {
        std.num.parse_u64(s)?
    } catch {
        std.Malformed { at } => fail .BadNumber { at },
        std.Overflow {} => fail .BadNumber { at: raw.len() },
    }
}

test "parse_count" {
    assert parse_count(" 12 ")? == 12
    let e = try parse_count("   ")
    assert e == .Err(.Empty)
    let bad = try parse_count("12x")
    assert bad == .Err(.BadNumber { at: 2 })
}
```
:::
:::

## What comes next

Continue with [Cleanup: defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html), [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html), or [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html).
