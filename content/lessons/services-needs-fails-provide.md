A Blood function states what it touches outside itself. The values and errors it returns go first in the signature, followed by the services it needs and the failures it can raise. The compiler checks those rows at every call site and selects the concrete service layer at compile time, so no runtime lookup or dependency injection framework sits between your code and the host.

This lesson covers the signature order `-> U needs { S } fails { E }`, multiple services and error types, `fail` forms, the `std.sys.Host` bundle, `provide` blocks at program and test boundaries, the standard test layers, lexical scoping of `provide`, and how package capabilities bound host access.

## Signature order and rows

Write the return type first, then `needs`, then `fails`:

```blood
fn f(x: T) -> U needs { S } fails { E }
```

- `needs { .. }` lists services or composite layers. It never names a concrete layer, a plain value, or a function; doing so is `effect_kind_mismatch`.
- `fails { .. }` lists error types: structs or enums satisfying `Discard`. Anything else, including `str`, is `invalid_error_type`. `?` and `fail` also require error types here, not arbitrary values.

Multiple entries are comma-separated. Raise an error with `fail`. When the function's `fails` row has one error type, `.Variant` can infer it from the unique variant; for a single-error struct or explicit clarity, write `fail Error { .. }`:

```blood
@derive(Copy, Show)
pub enum CountError {
    Missing
    TooBig { n: u64 }
}

pub fn checked_count(n: u64) -> u64 fails { CountError } {
    if n == 0 { fail .Missing }
    if n > 1000 { fail .TooBig { n } }
    n
}

@derive(Copy, Show)
pub struct TooBig { n: u64 }

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}
```

`checked_count` uses leading-dot `fail .Missing` and `fail .TooBig { n }`. `checked` names the struct error explicitly. A `fail` that the signature does not name is `undeclared_failure`; a caller that ignores an unhandled error is `unhandled_failure`.

A function can need several services and fail with several error types at once. Here `read_count` reads a file, parses a decimal integer, and validates the count, so its signature names every service and failure it can reach:

```blood
pub fn read_count(path: str) -> u64
    needs { std.sys.Fs }
    fails { std.sys.IoError, std.Malformed, std.Overflow, CountError } {
    let text: str = std.sys.Fs.read_text(path)?
    let n: u64 = std.num.parse_u64(text.trim())?
    checked_count(n)?
}
```

The `?` operator forwards each failure to the caller without converting it. That is why every error type produced by the calls appears in the `fails` row. If you want to present a smaller error surface, catch the lower-level failures and raise your own variant, as [Error handling with ?, ??, catch, and try](error-handling.html) shows.

A function that needs two services writes both in the same row. Its failures are separate from its services:

```blood
pub fn stamp() -> str needs { std.sys.Clock, std.sys.Env } {
    let mode: str = std.sys.Env.var("MODE") ?? "dev"
    let at: u64 = std.sys.Clock.now()
    "mode=$mode now=$at"
}
```

## Services, layers, and std.sys.Host

Every host capability is a service: `std.sys.Fs`, `std.sys.Env`, `std.sys.Clock`, `std.sys.Stdio`, and `std.sys.Process` are the ones you use most, alongside `Net`, `Poll`, `Unix`, `Dns`, `Signals`, `Tty`, `Random`, and `TlsRoots`. Each service ships a machine layer (the default) and, for most of them, deterministic test layers.

| Service | What it provides | Test layers |
|---|---|---|
| `std.sys.Fs` | Whole-file reads and writes, listings, metadata, paths | `std.sys.MemFs`, `std.sys.Fs.Empty` |
| `std.sys.Env` | Environment variables and command-line arguments | `std.sys.Env.Test`, `Env.Empty` |
| `std.sys.Clock` | Monotonic time, wall clock, zone offset, sleep | `std.sys.Clock.Fixed`, `Clock.Test` |
| `std.sys.Stdio` | Standard input, standard output, standard error | `Stdio.Capture`, `Stdio.Null`, `Stdio.BrokenPipe`, `Stdio.Full` |
| `std.sys.Process` | Child processes, process id, exit, signals | `std.sys.Process.Test` |

`std.sys.Host` is a composite layer bundle that wires the machine layers for Fs, Clock, Process, Net, Unix, Dns, Poll, Signals, Env, Stdio, Tty, Random, and TlsRoots in one name. It is roots-only and lazy: it charges each capability only when the body actually demands that member. It is convenient in a top-level `main`, but helpers should still declare the narrow service they use.

Two capabilities are deliberately outside `Host`. `std.os.Libc` is raw C access, not a `std.sys` service; it is separate from the bundle and packages using it need FFI access configured in the manifest. `std.tasks.*` services are also separate from `Host`. Prefer the `std.sys` service unless you genuinely need a raw system call.

## Provide at the root boundary

Roots, meaning `main` and test blocks, wire concrete layers with `provide { Layer } { ... }`. A helper declares `needs { ... }`; it cannot wire host services on its own without authority (`service_wiring`). A `main` leaves out of its own `needs` anything its body provides itself:

```blood
fn read_first(path: str) -> str
    needs { std.sys.Fs }
    fails { std.sys.IoError, std.Malformed } {
    std.sys.Fs.read_text(path)?
}

pub fn main() -> u8 {
    provide { std.sys.Host } {
        try {
            let text = read_first("note.txt")?
            std.sys.Stdio.write_out(text)?
            0
        } catch {
            std.sys.IoError { path, kind } => {
                std.sys.Stdio.eprintln("$path: $kind")
                1
            },
            std.Malformed { .. } => {
                std.sys.Stdio.eprintln("note.txt is not UTF-8")
                1
            },
        }
    }
}
```

`main` needs nothing itself because its body provides `std.sys.Host` for the block. `read_first` still declares `needs { std.sys.Fs }`, and the call inside the block is satisfied lexically.

A `provide` block is an expression: its value is the value of the body, so `let ns = provide { std.sys.Clock.Fixed } { std.sys.Clock.now() }` works, and the layer binding applies only inside that block. Inside one `provide { ... }`, the compiler topologically sorts distinct-service dependencies in any order and drops stateful layers in reverse construction order. Wrapping layers for the same service stack left to right above the base layer, so middleware chains such as `provide { S.Live, S.Auth, S.Log }` need no nested `provide` blocks.

A `main` that declares a service in its own `needs` row gets that service's default layer automatically when the layer is stateless and infallible, as with `needs { std.sys.Stdio }`. If a custom default layer has parameters, can fail, binds state, or registers cleanup, `main` cannot build it implicitly and you write `provide` explicitly. Tests never rely on implicit host wiring; they write `provide` so the test stays deterministic.

:::note Provide is lexical, not global
Two sibling `provide` blocks can use different layers for the same service. The layer is visible only inside its block, and stateful test layers start fresh for each `provide`.

```blood
test "two clocks, two blocks" {
    provide { std.sys.Clock.Fixed } {
        assert std.sys.Clock.now() == 0
    }
    provide { std.sys.Clock.Test } {
        std.sys.Clock.Test.advance(std.time.nanos(5))
        assert std.sys.Clock.now() == 5
    }
}
```

`Clock.Fixed` is stateless and always reports zero; `Clock.Test` is stateful and starts at zero for this block. `Clock.Test.advance` drives the paired control service that `provide` creates with the layer.
:::

## Replacing services in tests

`provide` at a test block swaps the outside world without mocks or monkey patching. The standard test layers cover the host services:

- `std.sys.MemFs` is an in-memory `Fs`. Files written in one `provide` block are invisible in the next one. The same block can call `std.sys.write_text`, `Fs.read_text`, `Fs.open`, and so on normally.
- `std.sys.Clock.Fixed` is the stateless zero clock (`now() == 0`, wall time at the Unix epoch, UTC, sleeps return at once). `std.sys.Clock.Test` is a controllable clock: `Clock.Test.advance(d)`, `set_step(d)`, `reset()`, and `reading()`. Each `provide` creates fresh state for both `Clock` and `ClockTestControl`; a helper that drives the clock outside the block declares `needs { std.sys.Clock.TestControl }`.
- `std.sys.Env.Test` answers environment variables and arguments from memory. Inside the block, `Env.Test.set(name, value)`, `unset(name)`, `push_arg(a)`, `clear_args()`, `set_hostname(h)`, and `var_count()` drive it. `Env.Empty` is a stateless empty environment with no variables or arguments.
- `std.sys.Stdio.Capture` captures standard output and error and feeds standard input. Inside the block, use `Stdio.Capture.feed_text(s)`, `stdout_text()`, `stderr_text()`, `stdin_left()`, and `clear_stdout()`. The `Stdio.Null`, `Stdio.BrokenPipe`, and `Stdio.Full` layers are stateless failure or discard behaviors for testing output errors.
- `std.sys.Process.Test` runs nothing: an empty program fails `NotFound`, every other command returns exit code `0` with empty `stdout` and `stderr`, `self_path` fails `NotFound`, and `pid` is `1`.
- `std.sys.Random.Fixed` is a deterministic random layer, and `std.sys.Fs.Empty` is a read-only empty filesystem.

```blood
test "fresh services in one provide" {
    provide {
        std.sys.MemFs, std.sys.Clock.Test, std.sys.Env.Test, std.sys.Stdio.Capture
    } {
        std.sys.write_text("/a.txt", "hi")?
        assert std.sys.Fs.read_text("/a.txt")? == "hi"

        assert std.sys.Clock.now() == 0
        assert std.sys.Env.var("MODE") is .None
        std.sys.Env.Test.set("MODE", "test")
        assert (std.sys.Env.var("MODE") ?? "") == "test"

        std.sys.Stdio.Capture.feed_text("in")
        std.sys.Stdio.write_out("out")?
        assert std.sys.Stdio.Capture.stdout_text()? == "out"
    }
}
```

Wrapping layers use `layer S.Wrap: S needs { S } { ... }` and can override a subset of operations, using trailing `..` to delegate the rest to the outer service. A layer may take `view` or `move` state, declare `fails`, bind `let` steps, and register `defer` or `errdefer` cleanup steps; operations may narrow or omit the service operation's `fails` row but never widen it. These rules are checked when `provide` is expanded, with `missing_provider`, `ambiguous_provider`, `provider_cycle`, and `layer_service_mismatch` diagnostics.

## Compile-time resolution and capabilities

Service calls are resolved statically. The `needs` row is part of the function's checked signature, callers must have the service in scope, and the compiler picks the layer named by the enclosing `provide` or default wiring. There is no dynamic service locator and no runtime lookup fallback: missing wiring is a compile-time `service_wiring` or `missing_provider` error, not a crash at startup. This is why a test can replace the filesystem or clock without changing a single line of the helper under test.

Services are open interfaces: any package can declare a service and write a layer for it, and pure code can use services too. A service may name a default layer, and a composite layer can group several layers under one name:

```blood
pub service Formatter default Formatter.Plain {
    fn format(name: str) -> str;
}

pub layer Formatter.Plain: Formatter {
    fn format(name: str) -> str { "hello, $name" }
}

pub fn greet(name: str) -> str needs { Formatter } {
    Formatter.format(name)
}
```

`greet` needs the interface, not the layer. `main` with `needs { Formatter }` builds `Formatter.Plain` automatically; a test writes `provide { Formatter.Plain } { ... }` or supplies a different layer.

Packages bound host access with `caps` in `package.blood`. `caps` lists the host capabilities a package may provide, pass on through `Dep { caps }`, or need in its `main`, drawn from `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, and `.Scheduler`. An omitted `caps` allows all capabilities for a local package and none for a fetched one; `[]` allows none. A `main` providing `std.sys.Host` therefore needs caps covering the host services it actually demands. Test dependencies have their own `test_caps`. See [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html) for manifest syntax and `Grant` rules for transitive dependencies.

:::trap Do not provide a concrete layer in needs
`needs { std.sys.Host }` is accepted because `Host` is a composite layer name, but `needs { std.sys.SystemFs }` or `needs { std.sys.Clock.Live }` fails with `effect_kind_mismatch`. List the service (`std.sys.Fs`, `std.sys.Clock`) in `needs` and put the concrete layer in `provide`.
:::

:::exercise Add a test layer for a custom service
Using the `Formatter` service from this lesson, add a `Formatter.Shout` layer whose `format` returns `"HELLO, $name"` instead of the plain greeting. Then write a test that calls `greet("ada")` once under `Formatter.Plain` and once under `Formatter.Shout`.

:::answer
```blood
pub service Formatter default Formatter.Plain {
    fn format(name: str) -> str;
}

pub layer Formatter.Plain: Formatter {
    fn format(name: str) -> str { "hello, $name" }
}

pub layer Formatter.Shout: Formatter {
    fn format(name: str) -> str { "HELLO, $name" }
}

pub fn greet(name: str) -> str needs { Formatter } {
    Formatter.format(name)
}

test "default and test layers" {
    let plain = provide { Formatter.Plain } { greet("ada") }
    assert plain == "hello, ada"
    let loud = provide { Formatter.Shout } { greet("ada") }
    assert loud == "HELLO, ada"
}
```

Both layers implement the same one-operation service, so `greet` never changes. Each `provide` block selects the implementation for its call and returns the result of `greet("ada")`. The same shape replaces `std.sys.Clock` or `std.sys.Fs` with a fixed clock or in-memory filesystem in a larger test suite.
:::
:::

## What comes next

Now that you can declare and supply effects, learn how to recover from failures in [Error handling with ?, ??, catch, and try](error-handling.html), and how to release resources on success and failure paths in [Cleanup: defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html). For a wider set of deterministic layers and scheduling, see [Deterministic tests with services and MemFs](deterministic-tests-services.html), and for manifest capability rules read [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
