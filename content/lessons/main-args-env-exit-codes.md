Blood puts the process edge on `std.os` and `std.sys`: `main` returns an exit code, `std.os.args()` and `std.sys.Env` read inputs, `std.sys.Stdio` and `std.sys.Fs` handle IO, and `std.sys.Process` runs children.

## Program entry and exit codes

```blood
pub fn main() { ... }                              // exits 0
pub fn main() -> u8 { ... }                        // returns exit status
pub fn main() fails { std.sys.IoError } { ... }    // uncaught failure exits 1
pub fn main() -> u8 fails { std.sys.IoError } { ... }
```

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } {
        let args = std.os.args()
        if args.len() == 0 {
            std.sys.Stdio.eprintln("usage: tool <file>")
            return 2
        }
        let text = std.sys.Fs.read_text(args[0]) catch {
            std.sys.IoError { path, .. } => { std.sys.Stdio.eprintln("$path: read failed"); return 1 },
            std.Malformed { .. } => { std.sys.Stdio.eprintln("not UTF-8"); return 1 },
        }
        std.sys.Stdio.write_out(text) catch {
            std.sys.IoError { kind, .. } => { std.sys.Stdio.eprintln("<stdout>: $kind"); return 1 },
        }
        0
    }
}
```

- Convention: `0` success, `1` operational error, `2` bad arguments.
- Uncaught failures print `blood failure: <Type>` to stderr and exit `1`.
- Avoid `std.os.exit(1)` (needs `std.os.Libc`, skips `defer`, cannot be intercepted in tests).

:::tip Keep main tiny
Delegate logic to `pub fn run(args: Vec<str>) -> u8 needs { std.sys.Env, std.sys.Stdio }` so tests can run it with `Stdio.Capture` and `Env.Test` while `main` only provides `std.sys.Host`.
:::

## Arguments and environment

```blood
provide { std.sys.Env.Test } {
    std.sys.Env.Test.push_arg("build")
    std.sys.Env.Test.push_arg("--release")
    let args = std.os.args()               // ["build", "--release"]
    std.sys.Env.arg(0)                     // .Some("build")
    std.sys.Env.arg(2)                     // .None

    std.sys.Env.Test.set("MODE", "release")
    std.sys.Env.var("MODE") ?? "dev"       // "release"
}
```

- `std.os.args()` and `std.sys.Env.arg(i)` need `std.sys.Env`. For the binary path, use `std.sys.Process.self_path()`; for raw `argv[0]`, use `std.sys.Env.arg0_bytes()` or `std.os.argv0_bytes()`.
- `Env.var(name)` returns `.None` if unset, invalid, or non-UTF-8. Variants: `var_non_empty`, `var_strict` (fails `std.Malformed`), `var_bytes`, `vars()`.
- Parse integers with `std.num.parse_u64(s.trim())` (fails `std.Malformed` / `std.Overflow`); check range before narrowing with `to_u8()`/`to_u16()`/`to_u32()` (they truncate).
- For longer CLIs, use `@derive(cli.Command)` (see [Standard library tour](std-tour.html) and [First-party packages and libraries](first-party-packages.html)).

:::trap args()[0] is not the program name
`std.os.args()[0]` is the first user argument. Do not index `[1]` to skip the executable.
:::

## Streams and files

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

| Operation | Behavior |
|---|---|
| `Stdio.write_out(bytes)` / `write_err_bytes(bytes)` | Write all bytes, no newline; fail `std.sys.IoError`. |
| `Stdio.eprintln(s)` | Write string + `\n` to stderr; infallible. |
| `Stdio.read_in(mut buf)` | Append one read to `Bytes`; returns `0` at EOF. |
| `Stdio.read_all_bytes(cap)` | Read to EOF; fails `IoKind.Invalid` past `cap`. |
| `Stdio.is_tty(fd)` | Check if fd `0`, `1`, or `2` is a terminal. |
| `Fs.read_text(path)` / `Fs.read(path)` | Whole UTF-8 `str` or `Vec<u8>`. |
| `std.sys.write_text(path, text)` / `Fs.write(path, bytes)` | Replace file contents. |

- Avoid `std.os.print` (needs `std.os.Libc`, outside `Host`, fails `std.os.Errno`). Use `std.sys.Stdio`.

## Child processes and scripts

```blood
pub fn git_version() -> str
    needs { std.sys.Process }
    fails { std.sys.IoError, std.sys.Nonzero } {
    let cmd = std.sys.command("git")
    std.sys.arg(mut cmd, "--version")
    std.sys.Process.run(cmd)?.stdout.trim()
}
// Under std.sys.Process.Test, non-empty commands return exit 0 with empty stdout/stderr.
```

- `Process.run(cmd)` fails `std.sys.Nonzero` on nonzero exit; `Process.run_status(cmd)` returns `Output { status, stdout, stderr }` (`Exit.Code`, `.Signal`, `.Unknown`).

```bash title="Terminal"
blood run script.blood -- one "two three"
```

```blood title="script.blood"
namespace echo_args

pub fn main() -> u8 fails { std.sys.IoError } {
    provide { std.sys.Host } {
        for arg in std.os.args() {
            std.sys.Stdio.write_out(arg.clone())?
            std.sys.Stdio.write_out("\n")?
        }
        0
    }
}
```

- Scripts run in an isolated `std`-only workspace (no `deps`). Give a script a `namespace` (or list in `unloaded`) so it does not collide with a package's `main`.

:::exercise Read a file or standard input
Write `source_text(args: Vec<str>) -> str needs { std.sys.Fs, std.sys.Stdio } fails { std.sys.IoError, std.Malformed }` reading `args[0]` when present and stdin otherwise. Test both paths with `MemFs` and `Stdio.Capture`.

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
        assert source_text(["/note.txt"])? == "from file"
        std.sys.Stdio.Capture.feed_text("from stdin")
        assert source_text([])? == "from stdin"
    }
}
```

One `provide` block replaces both services so both branches run deterministically in memory.
:::
:::

## What comes next

Next: [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html), [Capstone: Build a command-line app](capstone-cli.html), and [Deterministic tests with services and MemFs](deterministic-tests-services.html).
