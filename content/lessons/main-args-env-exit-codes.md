A command-line program has a small, well-defined edge: arguments come in, environment and files are read, output and diagnostics go out, and an exit code tells the caller what happened. Blood keeps that edge on `std.os` and `std.sys`: `main` returns an exit status, `std.os.args()` and `std.sys.Env` read the process inputs, `std.sys.Stdio` and `std.sys.Fs` handle IO, and `std.sys.Process` runs children.

This lesson shows the `main` signatures and exit code rules, argument and environment access without the program-name off-by-one, a complete CLI program with tests, standard stream and file handling without `std.os.print`, and how to run a single-file script with `blood run script.blood -- args`.

## Program entry and exit codes

A program entry is a top-level `pub fn main` with one of these shapes:

```blood
pub fn main() { ... }                          // exits 0 on return
pub fn main() -> u8 { ... }                    // returns the exit status
pub fn main() fails { std.sys.IoError } { ... } // uncaught failure exits 1
pub fn main() -> u8 fails { std.sys.IoError } { ... }
```

A `main` returning `()` exits `0`. A `main` returning `u8` uses that byte as the process exit code: `0` means success and nonzero means failure. Pick a small set of codes for a tool and keep it documented, for example `0` for success, `1` for an operational failure, and `2` for bad arguments. A `main` with a `fails` row that exits through an uncaught failure prints `blood failure: <Type>` to standard error and exits `1`; catch failures when you want a specific code or a useful message.

A root `main` can wire services with `provide { ... }`:

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } {
        let args: Vec<str> = std.os.args()
        if args.len() == 0 {
            std.sys.Stdio.eprintln("usage: tool <file>")
            2
        } else {
            let text: str = try {
                std.sys.Fs.read_text(args[0])?
            } catch {
                std.sys.IoError { path, .. } => {
                    std.sys.Stdio.eprintln("tool: $path: read failed")
                    return 1
                },
                std.Malformed { .. } => {
                    std.sys.Stdio.eprintln("tool: file is not UTF-8")
                    return 1
                },
            }
            try {
                std.sys.Stdio.write_out(text)?
            } catch {
                std.sys.IoError { kind, .. } => {
                    std.sys.Stdio.eprintln("tool: <stdout>: $kind")
                    return 1
                },
            }
            0
        }
    }
}
```

`provide { std.sys.Host }` supplies the Fs, Stdio, Env, Process, and other standard machine layers in one bundle. `main` leaves what it provides out of its own `needs` row, and the block's value is returned as the exit code. Avoid `std.os.exit(1)` for ordinary exits: it needs `std.os.Libc`, bypasses structured cleanup in `main`, and cannot be intercepted by tests. Returning a `u8` runs the normal scope exit, including `defer` cleanup, and gives the caller a predictable status.

The same program can be written with a `fails` row when you want failures to flow out:

```blood
pub fn main() fails { std.sys.IoError, std.Malformed } {
    provide { std.sys.Host } {
        let args: Vec<str> = std.os.args()
        let text: str = if args.len() > 0 {
            std.sys.Fs.read_text(args[0])?
        } else {
            std.sys.Stdio.read_all_bytes(std.u64.MAX)?.to_str()?
        }
        std.sys.Stdio.write_out(text)?
    }
}
```

This form is compact for scripts and filters. If `read_text`, `read_all_bytes`, `to_str`, or `write_out` fails, the failure leaves `main` uncaught and the process exits `1`. For a tool that should print `"tool: <path>: Permission denied"` instead of `blood failure: IoError`, catch the failure and return a `u8` code as in the first form.

:::tip Use a helper returning u8 for the body
Keep `main` tiny and return `u8` from a `run(args: Vec<str>) -> u8` helper. The helper can be tested with `provide { std.sys.Stdio.Capture, std.sys.Env.Test }`, while `main` only supplies `std.sys.Host` and passes `std.os.args()`. That keeps the entry point free of branching logic you cannot unit test.
:::

## Arguments and environment

`std.os.args()` returns the command-line arguments as `Vec<str>`. Index `0` is the first user argument, not the program name. The runtime reads `argv[i + 1]` for `std.sys.Env.arg(i)`, and `std.os.args()` collects those values in order. To get the program's own path, call `std.sys.Process.self_path()`; for raw `argv[0]` bytes, use `std.sys.Env.arg0_bytes()` or `std.os.argv0_bytes()`.

```blood
test "args starts at the first user argument" {
    provide { std.sys.Env.Test } {
        std.sys.Env.Test.push_arg("build")
        std.sys.Env.Test.push_arg("--release")
        let args: Vec<str> = std.os.args()
        assert args.len() == 2
        assert args[0] == "build"
        assert args[1] == "--release"
        assert std.sys.Env.arg(0) == .Some("build")
        assert std.sys.Env.arg(2) is .None
    }
}
```

`std.os.args()` needs `std.sys.Env`, as does `std.sys.Env.arg(i)`. Both skip the program name. Under `blood run`, arguments after the entry or after `--` are passed through the same way: `blood run app.main -- --verbose file.txt` gives `["--verbose", "file.txt"]`, so `args[0]` is `"--verbose"`.

Environment variables are read with `std.sys.Env.var(name) -> Option<str>`. It returns `.None` when the variable is unset, the name is invalid, or the value is not valid UTF-8; it never produces replacement characters. Use `var_non_empty(name)` to treat an empty value as absent, `var_strict(name)` to fail `std.Malformed` on non-UTF-8 instead of returning `None`, or `var_bytes(name)` for the raw bytes. `std.sys.Env.vars()` returns the environment entries that are valid UTF-8.

```blood
test "read environment with a default" {
    provide { std.sys.Env.Test } {
        assert std.sys.Env.var("MODE") is .None
        std.sys.Env.Test.set("MODE", "release")
        assert (std.sys.Env.var("MODE") ?? "dev") == "release"
        assert std.sys.Env.var("MODE") == .Some("release")
    }
}
```

Parse numeric arguments after trimming, with `std.num.parse_u64(s)` or `std.text.parse_u64(s)`. Both fail `std.Malformed` on bad syntax and `std.Overflow` when the value does not fit `u64`; catch both and return the usage exit code. Check a range before narrowing with `to_u8()`, `to_u16()`, or `to_u32()`, because integer-to-integer `to_*` conversions keep the low bits and do not trap when the value does not fit. For longer command lines, `@derive(cli.Command)` generates typed parsing, help, and version handling; see [Standard library tour](std-tour.html) and [First-party packages and libraries](first-party-packages.html).

## A complete CLI program

The following program repeats text a requested number of times. It parses the count safely, falls back to an environment variable for the text, writes to standard output through `Stdio`, reports usage errors on standard error, and returns distinct exit codes.

```blood title="src/main.blood"
namespace repeat_cli

priv fn usage() -> u8 needs { std.sys.Stdio } {
    std.sys.Stdio.eprintln("usage: repeat <count> [text]")
    2
}

pub fn run(args: Vec<str>) -> u8 needs { std.sys.Env, std.sys.Stdio } {
    if args.len() == 0 { return usage() }
    let raw_count: str = args[0].clone()
    let count: u64 = try {
        std.num.parse_u64(raw_count.trim())?
    } catch {
        std.Malformed { .. } => return usage(),
        std.Overflow {} => return usage(),
    }
    if count > 1000 {
        std.sys.Stdio.eprintln("repeat: count must be at most 1000")
        return 2
    }
    let text: str = if args.len() > 1 {
        args[1].clone()
    } else {
        std.sys.Env.var("REPEAT_TEXT") ?? "hello"
    }
    let out = std.bytes.Bytes.new()
    for _p in 0..count {
        out.push_str(text)
        out.push_byte('\n')
    }
    try {
        std.sys.Stdio.write_out(out.view_of())?
    } catch {
        std.sys.IoError { kind, .. } => {
            std.sys.Stdio.eprintln("repeat: <stdout>: $kind")
            return 1
        },
    }
    0
}

pub fn main() -> u8 {
    provide { std.sys.Host } {
        run(std.os.args())
    }
}

test "repeats text from arguments" {
    provide { std.sys.Stdio.Capture, std.sys.Env.Test } {
        std.sys.Env.Test.push_arg("3")
        std.sys.Env.Test.push_arg("hi")
        assert run(std.os.args()) == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "hi\nhi\nhi\n"
        assert std.sys.Stdio.Capture.stderr_text()? == ""
    }
}

test "falls back to the environment" {
    provide { std.sys.Stdio.Capture, std.sys.Env.Test } {
        std.sys.Env.Test.set("REPEAT_TEXT", "bye")
        std.sys.Env.Test.push_arg("1")
        assert run(std.os.args()) == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "bye\n"
    }
}

test "bad input returns exit code 2 and prints usage" {
    provide { std.sys.Stdio.Capture, std.sys.Env.Test } {
        std.sys.Env.Test.push_arg("many")
        assert run(std.os.args()) == 2
        assert std.sys.Stdio.Capture.stdout_text()? == ""
        assert std.sys.Stdio.Capture.stderr_text()? == "usage: repeat <count> [text]\n"
    }
    provide { std.sys.Stdio.Capture, std.sys.Env.Test } {
        std.sys.Env.Test.push_arg("5000")
        assert run(std.os.args()) == 2
        assert std.sys.Stdio.Capture.stderr_text()? == "repeat: count must be at most 1000\n"
    }
}
```

`eprintln` adds the trailing newline, so the captured stderr compares against the usage message plus `\n`. Angle brackets and square brackets are ordinary characters inside a string literal.

In `run`, `count` is capped at `1000` before any loop runs. Both numeric parse failures return the usage exit code `2`. The text argument is cloned because it is read from the borrowed argument vector, and the environment fallback uses `Env.var(...) ?? "hello"`. The output buffer collects the whole response and writes it in one `Stdio.write_out` call; a failed write is caught and reported on standard error with exit code `1`. `main` only wires `std.sys.Host` and calls `run(std.os.args())`.

The tests replace `Stdio` with `Stdio.Capture` and `Env` with `Env.Test`. No terminal or process environment is touched. `Env.Test.push_arg` feeds the arguments that `std.os.args()` reads, `Env.Test.set` seeds `REPEAT_TEXT`, and `Stdio.Capture.stdout_text()` / `stderr_text()` return what the program wrote. Each `provide` block starts with fresh capture and environment state, so the two blocks inside the last test do not leak stderr between cases.

## Standard streams and files without std.os.print

`std.sys.Stdio` is the standard stream service. `write_out(bytes)` writes all bytes to standard output without adding a newline and fails `std.sys.IoError`. `write_err_bytes(bytes)` does the same for standard error. `eprintln(s)` writes a string followed by a newline to standard error and drops a failed write; it cannot fail, so it is safe to use on error paths where output itself may be broken. `read_in(mut buf)` appends one read to a `Bytes` and returns the count (`0` at end of input); `read_all_bytes(cap)` reads to end of input with a byte cap, failing `IoKind.Invalid` when more than `cap` bytes arrive. Use `std.u64.MAX` for no practical cap, or a smaller number to reject oversized input.

```blood
pub fn read_input(args: Vec<str>) -> str
    needs { std.sys.Fs, std.sys.Stdio }
    fails { std.sys.IoError, std.Malformed } {
    if args.len() > 0 {
        std.sys.Fs.read_text(args[0])?
    } else {
        std.sys.Stdio.read_all_bytes(std.u64.MAX)?.to_str()?
    }
}
```

Use `std.sys.Fs.read_text(path)` for whole-file UTF-8 reads; it fails `std.sys.IoError` and `std.Malformed` when the file is not valid UTF-8. `std.sys.Fs.read(path)` returns `Vec<u8>` when you need bytes, and `std.sys.Fs.write(path, bytes)` replaces a file. `std.sys.write_text(path, text)` writes text in one call. For streaming, open a descriptor with `Fs.open` and write with `Fs.write_all`, closing it with `defer Fs.close_quiet(move fd)`. `std.sys.Stdio.is_tty(fd)` answers whether descriptor `0`, `1`, or `2` is a terminal, which is useful for deciding whether to emit color or plain progress output.

Avoid `std.os.print` in normal programs. `std.os.print` needs `std.os.Libc` and fails `std.os.Errno`; `std.os.Libc` is raw C access, not part of `std.sys.Host`, and needs FFI access configured in the manifest. `std.sys.Stdio.write_out` and `eprintln` are the service-based replacements: they are included in `Host`, require only the `.Stdio` capability, and can be replaced with `Stdio.Capture`, `Stdio.Null`, `Stdio.BrokenPipe`, or `Stdio.Full` in tests. The same rule applies to `std.os.exit`: return `u8` from `main` instead.

:::trap args()[0] is not the program name
A common bug is calling `std.os.args()[1]` to skip the executable. Blood's `std.os.args()` already omits the program name, so `args()[0]` is the first argument the user typed. The program path is `std.sys.Process.self_path()`, and raw `argv[0]` bytes are `std.sys.Env.arg0_bytes()`. Likewise `std.sys.Env.arg(0)` is the first argument after the program name.
:::

## Child processes and single-file scripts

`std.sys.Process` runs child programs. Build a `std.sys.Command` with `std.sys.command(program)`, append arguments with `std.sys.arg(mut cmd, a)`, then call `std.sys.Process.run(cmd)`. `run` fails `std.sys.IoError` on spawn or stream failures and `std.sys.Nonzero` when the child exits nonzero; the `std.sys.Output` carries `status` (`std.sys.Exit.Code { code }`, `.Signal { number }`, or `.Unknown`), `stdout`, and `stderr`. Use `std.sys.Process.run_status(cmd)` when a nonzero exit is an expected result and you want to inspect `status` and streams without turning it into a failure.

```blood
pub fn git_version() -> str
    needs { std.sys.Process }
    fails { std.sys.IoError, std.sys.Nonzero } {
    let cmd = std.sys.command("git")
    std.sys.arg(mut cmd, "--version")
    let out: std.sys.Output = std.sys.Process.run(cmd)?
    out.stdout.trim()
}

test "child process output is data" {
    provide { std.sys.Process.Test } {
        assert git_version()? == ""
    }
}
```

`std.sys.Process.Test` is the deterministic test layer: every non-empty command returns exit code `0` with empty `stdout` and `stderr`, so the test checks the plumbing without invoking `git`. `std.sys.command` defaults both streams to `Stream.Capture`, so normal runs keep stdout and stderr in `Output`; `run_status` returns the same shape for scripts that inspect failures.

Single-file scripts use a separate entry path from packages:

```bash title="Terminal"
blood run script.blood -- add 2 3
```

Everything after `--` reaches `std.os.args()` starting at index `0`. A script runs in an isolated `std`-only workspace, so it cannot import package dependencies; use a package entry such as `blood run app.main -- ...` when you need `deps`. Inside a package root without `src:`, `blood check` also loads top-level `.blood` files, so an un-namespaced `pub fn main()` collides with the package entry (`duplicate_definition`). Give a script a `namespace` declaration, list it in `unloaded` in `package.blood`, or put it in its own folder with a `package.blood`. `blood check` and `blood test` are not script mode; keep testable logic in functions in a package and keep the script's `main` as a thin wrapper around them.

A small script takes the same shape as a package program:

```blood title="script.blood"
namespace echo_args

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } {
        for arg in std.os.args() {
            let text: str = arg.clone()
            std.sys.Stdio.write_out(text)?
            std.sys.Stdio.write_out("\n")?
        }
        0
    }
}
```

Run it with `blood run script.blood -- one "two three"`. The `namespace echo_args` keeps the script distinct if it sits in a package root. The `fails { std.sys.IoError }` row lets `?` propagate a broken-pipe or write failure; an uncaught failure exits `1`, while a successful loop returns `0`.

:::exercise Read a file or standard input
Write `source_text(args: Vec<str>) -> str needs { std.sys.Fs, std.sys.Stdio } fails { std.sys.IoError, std.Malformed }` that reads `args[0]` as UTF-8 text when an argument is present and otherwise reads all of standard input. Add a test that covers both paths under `provide { std.sys.MemFs, std.sys.Stdio.Capture }`.

:::answer
```blood
pub fn source_text(args: Vec<str>) -> str
    needs { std.sys.Fs, std.sys.Stdio }
    fails { std.sys.IoError, std.Malformed } {
    if args.len() > 0 {
        std.sys.Fs.read_text(args[0])?
    } else {
        std.sys.Stdio.read_all_bytes(std.u64.MAX)?.to_str()?
    }
}

test "read a file or stdin" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("/note.txt", "from file")?
        let from_file: Vec<str> = ["/note.txt"]
        assert source_text(from_file)? == "from file"

        std.sys.Stdio.Capture.feed_text("from stdin")
        let no_args: Vec<str> = []
        assert source_text(no_args)? == "from stdin"
    }
}
```

`args.len() > 0` selects the file branch; `Fs.read_text` fails `IoError` or `Malformed`, and the `fails` row forwards both. With no argument, `Stdio.read_all_bytes(std.u64.MAX)` collects the captured input and `to_str()` validates it. The single `provide` block replaces both host services, so the test stays fast and deterministic.
:::
:::

## What comes next

Next, learn to read compiler diagnostics and distinguish traps from failures in [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html). For the full argument, file, JSON, and test flow of a finished tool, follow [Capstone: Build a command-line app](capstone-cli.html), and for testing service replacements more deeply see [Deterministic tests with services and MemFs](deterministic-tests-services.html).
