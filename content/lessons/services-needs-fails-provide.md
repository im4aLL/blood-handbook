Blood functions declare external effects and failures in their signature: `-> U needs { S } fails { E }`. The compiler checks both rows at every call site and resolves concrete layers statically with `provide`, with no runtime DI container.

## Signature order and rows

```blood
fn f(x: T) -> U needs { S } fails { E }
```

```blood
@derive(Copy, Show)
pub enum CountError { Missing, TooBig { n: u64 } }

pub fn checked_count(n: u64) -> u64 fails { CountError } {
    if n == 0 { fail .Missing }            // inferred from single enum in fails
    if n > 1000 { fail .TooBig { n } }
    n
}

pub fn read_count(path: str) -> u64
    needs { std.sys.Fs }
    fails { std.sys.IoError, std.Malformed, std.Overflow, CountError } {
    let text = std.sys.Fs.read_text(path)?
    let n = std.num.parse_u64(text.trim())?
    checked_count(n)?
}
```

- `needs { .. }` lists services or composite layers (concrete layers or values fail `effect_kind_mismatch`).
- `fails { .. }` lists `Discard` struct/enum error types (`str` or non-`Discard` fails `invalid_error_type`).
- Unlisted `fail` is `undeclared_failure`; ignored failure is `unhandled_failure`.
- List multiple services in the same row: `needs { std.sys.Clock, std.sys.Env }`. Catch and convert errors as in [Error handling with ?, ??, catch, and try](error-handling.html).

## Services, layers, and std.sys.Host

| Service | Provides | Test layers |
|---|---|---|
| `std.sys.Fs` | File reads, writes, dirs, paths | `std.sys.MemFs`, `std.sys.Fs.Empty` |
| `std.sys.Env` | Env vars, command-line args | `std.sys.Env.Test`, `Env.Empty` |
| `std.sys.Clock` | Monotonic/wall clock, zone, sleep | `std.sys.Clock.Fixed`, `Clock.Test` |
| `std.sys.Stdio` | stdin, stdout, stderr | `Stdio.Capture`, `Null`, `BrokenPipe`, `Full` |
| `std.sys.Process` | Child processes, pid, exit | `std.sys.Process.Test` |

- Also in `std.sys`: `Net`, `Poll`, `Unix`, `Dns`, `Signals`, `Tty`, `Random`, and `TlsRoots`.
- `std.sys.Host` is a roots-only, lazy composite bundle of those machine layers (charges only members demanded by the body).
- Outside `Host`: `std.os.Libc` (raw C access, needs FFI config) and `std.tasks.*`.

## Provide at the root boundary

Only roots (`main` and `test` blocks) wire layers with `provide { Layer } { ... }`; helpers doing so fail `service_wiring`.

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } {
        try {
            let text = std.sys.Fs.read_text("note.txt")?
            std.sys.Stdio.write_out(text)?
            0
        } catch {
            std.sys.IoError { path, kind } => { std.sys.Stdio.eprintln("$path: $kind"); 1 },
            std.Malformed { .. } => { std.sys.Stdio.eprintln("note.txt is not UTF-8"); 1 },
        }
    }
}
```

- `provide` is a lexical expression returning its body's value.
- Distinct services in one `provide { ... }` are topologically sorted and stateful layers drop in reverse order.
- Same-service wrapping layers stack left to right: `provide { S.Live, S.Auth, S.Log }`.
- `main` gets a default layer automatically only when the layer is stateless and infallible.

:::note Provide is lexical, not global
Two sibling `provide` blocks get independent layers, and stateful test layers start fresh for each block.
:::

## Replacing services in tests

```blood
provide {
    std.sys.MemFs, std.sys.Clock.Test, std.sys.Env.Test, std.sys.Stdio.Capture
} {
    std.sys.write_text("/a.txt", "hi")?
    std.sys.Fs.read_text("/a.txt")?        // "hi"

    std.sys.Clock.Test.advance(std.time.nanos(5))
    std.sys.Clock.now()                    // 5

    std.sys.Env.Test.set("MODE", "test")
    std.sys.Env.var("MODE")                // .Some("test")

    std.sys.Stdio.write_out("out")?
    std.sys.Stdio.Capture.stdout_text()?   // "out"
}
```

- Control services (`Clock.TestControl`, `Env.TestControl`, `Stdio.CaptureControl`) are wired alongside their test layers; helpers driving them declare `needs { ...TestControl }`.
- Wrapping layers use `layer S.Wrap: S needs { S } { ... }` with trailing `..` to delegate remaining ops (may narrow `fails`, never widen).
- Wiring errors: `missing_provider`, `ambiguous_provider`, `provider_cycle`, `layer_service_mismatch`.

## Custom services and capabilities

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

let s = provide { Formatter.Plain } { greet("ada") }  // "hello, ada"
```

- `package.blood` bounds host access with `caps` (and `test_caps`): `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, `.Scheduler`.
- Omitted `caps` allows all locally and none for fetched packages; `[]` allows none. See [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).

:::trap Never put a concrete layer in needs
`needs { std.sys.SystemFs }` fails with `effect_kind_mismatch`. Name the service (`std.sys.Fs`) in `needs` and the layer in `provide`.
:::

:::exercise Add a test layer for a custom service
Add `Formatter.Shout` returning `"HELLO, $name"` and test `greet("ada")` under both `Formatter.Plain` and `Formatter.Shout`.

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
    assert provide { Formatter.Plain } { greet("ada") } == "hello, ada"
    assert provide { Formatter.Shout } { greet("ada") } == "HELLO, ada"
}
```

Both layers implement `Formatter`, so `greet` stays unchanged and each `provide` swaps its behavior.
:::
:::

## What comes next

Next: [Error handling with ?, ??, catch, and try](error-handling.html), [Cleanup: defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html), [Deterministic tests with services and MemFs](deterministic-tests-services.html), and [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
