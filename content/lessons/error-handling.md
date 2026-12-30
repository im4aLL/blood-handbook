Blood treats failures as typed values checked at compile time. A function that can fail lists its error types in the `fails` row, raises them with `fail`, and forwards them with `?`. Callers decide whether to propagate the failure, replace it with a default, catch a named variant, or wrap it in a smaller error type. Nothing throws an untyped exception, and nothing converts one error type into another unless you write the conversion.

This lesson covers custom failure types, `?` propagation, `??` defaults, `try` blocks and functions, `catch` patterns with joins and pass-on arms, layered error handling without implicit conversions, and the line between failures and traps. It complements [Option, Result, and fallible values](option-result.html), which covers the `Option` and `Result` enums as data.

## Declaring failures and raising them

A failure type is a struct or an enum that satisfies `Discard`. Put its name in the function's `fails` row and raise a value with `fail`:

```blood
@derive(Copy, Eq, Show)
pub enum ParseError {
    Empty
    TooBig { n: u64 }
}

pub fn parse_limit(raw: str) -> u64 fails { ParseError } {
    let s: str = raw.trim()
    if s.len() == 0 { fail .Empty }
    let n: u64 = try {
        std.num.parse_u64(s)?
    } catch {
        std.Malformed { .. } => fail .Empty,
        std.Overflow {} => fail .TooBig { n: 0 },
    }
    if n > 1000 { fail .TooBig { n } }
    n
}
```

`fail .Empty` and `fail .TooBig { n }` infer `ParseError` because the function's `fails` row names one error type with those variants. For a struct error, or when you want the type spelled out, name it explicitly:

```blood
@derive(Copy, Eq, Show)
pub struct TooBig { pub n: u64 }

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}
```

The `fails` row is not a list of variants; it is a list of error types. A function can fail with several types, and a caller can join their patterns when handling them. Error types must be structs or enums; a `fails` entry that names anything else, including `str`, is `invalid_error_type`. `Result<T, str>` is still a valid value type, but `str` cannot cross a `fails` row or a `?` boundary as an error. A `fail` whose type is missing from the row is `undeclared_failure`, and a call whose failure is neither caught nor listed is `unhandled_failure`.

## Propagating with ? and defaulting with ??

`?` forwards a failure to the caller. On a `Result<T, E>` it returns `.Err(e)` when the enclosing function returns `Result<T, E>`, and otherwise raises `e` in a `fails` function, a `try` block, or a test. On an `Option`, `?` returns `.None` early, and is allowed only in an `Option`-returning function. The error type is never converted: a `Result<u64, TooBig>` raises `TooBig`, not some wrapper, and a `fails { TooBig }` call can only be used in a context that names or handles `TooBig`.

```blood
pub fn checked_result(n: u64) -> Result<u64, TooBig> {
    try checked(n)
}

pub fn sum_checked(a: u64, b: u64) -> u64 fails { TooBig } {
    let x: u64 = checked(a)?
    let y: u64 = checked(b)?
    x + y
}
```

`try checked(n)` wraps a single call whose failure set is one error type into `Result<u64, TooBig>`; if the call cannot fail, `try` is rejected as unnecessary. `sum_checked` propagates `TooBig` from both calls with `?`.

`??` supplies a default for `.None` or for a failing call. It is right-associative, so `a ?? b ?? c` groups as `a ?? (b ?? c)`. `??` removes every failure the call can raise, which is convenient when any failure means the same fallback, and dangerous when you need to tell failures apart:

```blood
pub fn limit_or_default(n: u64) -> u64 {
    checked(n) ?? 50
}

pub fn mode_or_dev() -> str needs { std.sys.Env } {
    std.sys.Env.var("MODE") ?? "dev"
}
```

:::trap ?? drops every failure
`pick(n) ?? 0` compiles even when `pick` fails with several unrelated error types. If a caller needs to distinguish a missing file from a malformed number, use a `catch` with named arms; do not hide both behind a default.
:::

## Catching specific failures

`try { ... } catch { ... }` evaluates a block, propagates failures with `?`, and handles them in catch arms. An arm names a pattern from the error type: an enum variant such as `ParseError.Empty`, a struct with `TooBig { n }` or `TooBig { .. }`, or a standard pattern such as `std.Malformed { at }`. Every failure the body can raise must be covered, or the arms must end with `_ => ?` to re-raise the rest or `_ => value` to default it.

```blood
@derive(Copy, Eq, Show)
pub struct Low { code: u64 }

@derive(Copy, Eq, Show)
pub struct High { code: u64 }

pub fn choose(n: u64) -> u64 fails { Low, High } {
    if n == 1 {
        fail Low { code: 10 }
    } else if n == 2 {
        fail High { code: 20 }
    } else {
        n
    }
}

pub fn lenient(n: u64) -> u64 fails { High } {
    try {
        choose(n)?
    } catch {
        Low { .. } => 0,
        _ => ?,
    }
}

test "catch joins patterns and passes on the rest" {
    let joined: u64 = try { choose(2)? } catch { Low { code } | High { code } => code }
    assert joined == 20
    assert lenient(1) == 0
    assert lenient(7) == 7
    let passed: bool = try {
        lenient(2)?
        false
    } catch {
        High { code } => code == 20,
    }
    assert passed
}
```

`Low { code } | High { code }` joins patterns from two different error types because both bind the same name with the same type. `lenient` handles `Low` and re-raises the remaining `High` with `_ => ?`; its `fails` row is therefore smaller than `choose`'s.

A trailing arm `e => ...` catches whatever the earlier arms leave. When only one error type remains, `e` can be formatted with `"$e"` if that type has `Show`. When several error types remain, `e` cannot be printed generically and can only be re-raised with `fail e`; match each error type explicitly instead. The `SilentCatch` and `EmptyCatchSwallow` lints warn when a catch-all drops a failure or when an arm returns `()` or `""` without making the decision deliberate. An arm for a failure the body cannot raise is `unreachable_catch_arm`.

Catch guards (`pat if cond => ...`) must be pure and read-only: no assignment, mutation, move, `defer`, `fail`, or calls with `needs`, or the checker reports `invalid_pattern_guard`. Move effectful work into the arm body.

A postfix `expr catch { ... }` on the same line wraps the whole operand like `try`. That means `f(g()?) catch { ... }` also catches a failure from `g()?` inside the argument list. Bind the argument first when you want to catch only `f`:

```blood
let arg: u64 = checked(50) ?? 0
let result: u64 = checked(arg) catch { TooBig { .. } => 0 }
```

Postfix `catch` is concise for defaults at the end of a chain; named `try` blocks are clearer when several calls share one handler. The postfix form also works on ternary-shaped expressions and calls, so `checked(200) catch { TooBig { n } => n }` returns `200`.

## Layered handling without conversions

Blood has no implicit error conversion and no `From`-style `?` operator. If a lower function fails with `std.sys.IoError` and `std.Malformed`, a higher function whose `fails` row names only `ConfigError` must explicitly catch and raise its own error:

```blood
@derive(Copy, Eq, Show)
pub enum ConfigError {
    ReadFailed
    BadPort { line: u64 }
}

pub fn load_port(path: str) -> u16 needs { std.sys.Fs } fails { ConfigError } {
    let text: str = try {
        std.sys.Fs.read_text(path)?
    } catch {
        std.sys.IoError { .. } => fail .ReadFailed,
        std.Malformed { .. } => fail .ReadFailed,
    }
    let line: str = text.trim()
    if line.len() == 0 { fail .BadPort { line: 0 } }
    let n: u64 = try {
        std.num.parse_u64(line)?
    } catch {
        std.Malformed { .. } => fail .BadPort { line: 0 },
        std.Overflow {} => fail .BadPort { line: 0 },
    }
    if n > 65535 { fail .BadPort { line: 0 } }
    n.to_u16()
}

test "port loader wraps lower-level failures" {
    provide { std.sys.MemFs } {
        std.sys.write_text("/port", "8080")?
        assert load_port("/port")? == 8080

        std.sys.write_text("/port", "70000")?
        let bad: bool = try {
            load_port("/port")?
            false
        } catch {
            ConfigError.BadPort { .. } => true,
            ConfigError.ReadFailed => false,
        }
        assert bad

        let missing: bool = try {
            load_port("/missing")?
            false
        } catch {
            ConfigError.ReadFailed => true,
            ConfigError.BadPort { .. } => false,
        }
        assert missing
    }
}
```

There are two valid shapes for a layered API. Keep the lower error types in the `fails` row and let callers see them all, as `read_count` does in [Services: needs, fails, and provide](services-needs-fails-provide.html), or catch them here and raise the variants of one domain error. The first keeps detail and reduces mapping code; the second gives callers a small, stable error surface. Both are explicit. `?` alone never bridges two different error types.

When a function returns `Result`, `?` has the same non-converting rule: `pub fn run() -> Result<u64, ConfigError>` cannot apply `?` to an `IoError`-failing call unless `ConfigError` is the error type being returned. Convert with a `try`/`catch` as above, or change the `Result`'s error type.

## Failures, traps, and standard errors

Failures are part of the type system: they are declared, propagated, caught, and counted as normal control flow. Traps are runtime checks with no `fails` row. They stop the process, cannot be caught by `catch`, and skip user `defer` and `errdefer` cleanup. Native binaries exit `101` on a trap; tests report the trap code and location.

| Situation | Failure | Trap |
|---|---|---|
| Declaration | `fails { E }`, `Result<T, E>`, `Option<T>` | No declaration |
| Raised by | `fail`, `?`, failing standard call | Bounds, overflow, division by zero, `assert` |
| Handled by | `catch`, `??`, `try`, `?` | Not catchable at runtime |
| Cleanup | `defer` and `errdefer` run | Defers are skipped |
| Unhandled | `blood failure: <Type>`, exit `1` | Trap code, native exit `101` |
| Typical API | `v.get(i)?` fails `NotFound` | `v[i]` traps `bounds_check` |

The standard library uses three small error shapes:

- `std.NotFound` is an empty struct (`NotFound {}`), raised by `Vec.get`, `Vec.pop`, `Map.get`, `std.text.find`, and other lookups. Handle it with `catch { NotFound {} => default }`, or use an Option-returning method when absence is normal.
- `std.Malformed { at: u64 }` marks invalid syntax or encoding. `at` is the first bad byte offset or the input length when the input ends too soon. UTF-8 validation, `Fs.read_text`, and numeric parsers raise it.
- `std.Overflow {}` marks a numeric parse that does not fit its integer type. `std.num.parse_u64` and `std.text.parse_u64` raise it alongside `Malformed`.

`std.sys.Fs.read_text` fails `std.sys.IoError` and `std.Malformed`. `std.sys.IoError { kind, path }` carries an `IoKind` such as `.NotFound`, `.Denied`, `.Exists`, `.IsDir`, or `.BrokenPipe`; match `IoError { kind, .. }` when only the kind matters. `std.sys.Stdio.write_out` fails `std.sys.IoError` with `path` set to `"<stdout>"`, `read_all_bytes` names `"<stdin>"`, and `write_err_bytes` names `"<stderr>"`.

```blood
pub fn word_count_or_zero(map: Map<str, u64>, key: str) -> u64 {
    try {
        map.get(key)?
    } catch {
        NotFound {} => 0,
    }
}

pub fn read_text_lossy(path: str) -> str
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let raw: Vec<u8> = std.sys.Fs.read(path)?
    std.text.from_utf8_lossy(raw.view_of())
}
```

`word_count_or_zero` handles the only failure `Map.get` can raise. `read_text_lossy` calls `Fs.read` instead of `Fs.read_text`, so a non-UTF-8 file becomes replacement characters rather than a `Malformed` failure. Use `v.get(i)?` when a missing index should be recoverable; keep `v[i]` for cases where an out-of-range index is a bug, since a trap is honest there.

:::tip Catch only what you can name
Prefer an explicit arm for each error you intend to handle and `_ => ?` for the rest. It keeps the `fails` row of the caller accurate, avoids `SilentCatch` warnings, and prevents a new error type from disappearing into a catch-all after a dependency changes.
:::

:::exercise Convert a parse failure into a domain error
Write `parse_count(raw: str) -> u64 fails { CountError }` where `CountError` has `Empty` and `BadNumber { at: u64 }` variants. Trim the input; if empty, fail `Empty`; parse with `std.num.parse_u64`; on `Malformed { at }` fail `BadNumber { at }`; on `Overflow {}` fail `BadNumber { at: raw.len() }`. Include a test for each path.

:::answer
```blood
@derive(Copy, Eq, Show)
pub enum CountError {
    Empty
    BadNumber { at: u64 }
}

pub fn parse_count(raw: str) -> u64 fails { CountError } {
    let s: str = raw.trim()
    if s.len() == 0 { fail .Empty }
    let n: u64 = try {
        std.num.parse_u64(s)?
    } catch {
        std.Malformed { at } => fail .BadNumber { at },
        std.Overflow {} => fail .BadNumber { at: raw.len() },
    }
    n
}

test "parse_count names the failure" {
    assert parse_count(" 12 ")? == 12
    let empty: bool = try {
        parse_count("   ")?
        false
    } catch {
        CountError.Empty => true,
        CountError.BadNumber { .. } => false,
    }
    assert empty
    let bad: bool = try {
        parse_count("12x")?
        false
    } catch {
        CountError.BadNumber { at } => at == 2,
        CountError.Empty => false,
    }
    assert bad
}
```

`try` turns the lower parser failure into a `Result` only long enough for the `catch` arms to read it. Each arm raises a `CountError` variant, so `parse_count` never exposes `Malformed` or `Overflow` to its caller. The catch covers every failure the parse can raise, and the tests match the variants explicitly instead of using a catch-all.
:::
:::

## What comes next

Next, learn how to release files and other resources on every exit path in [Cleanup: defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html), and how `main` reports failures and exit codes in [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html). For the complete error and service set, see the [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html) lesson and the [Capstone: Build a command-line app](capstone-cli.html).
