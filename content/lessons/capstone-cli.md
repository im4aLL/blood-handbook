A command-line tool is the smallest complete Blood program: it parses arguments, reads files, writes output, reports errors, returns an exit code, and can be tested without a terminal. This capstone builds `logstats`, a std-only tool that reads a text log, counts lines by level (INFO, WARN, ERROR, or other), and prints either a one-line summary or JSON.

You will create the package with `blood new`, split the analysis into a pure module, wire a testable `run` around `std.os.args()`, replace the host filesystem and streams in tests with `MemFs` and `Stdio.Capture`, verify a real temporary directory with `TempDir`, and build a release binary. The core app uses only `std`, so it compiles without dependencies or FFI; an optional upgrade shows how `@derive(cli.Command)` replaces the hand-written argument parser.

## Create the project and set the exit-code contract

Start a binary package with the standard scaffold, then replace its sample `main.blood` and add the two source files this project uses:

```bash title="Terminal"
blood new logstats
cd logstats
```

The scaffold creates `package.blood`, `main.blood`, `.gitignore`, `.gitattributes`, and `AGENTS.md`. `blood new` names the package from the folder and writes an `entry` that points at `logstats.main`, so the final layout is:

| File | Responsibility |
|---|---|
| `package.blood` | Package name, version, and program entry |
| `stats.blood` | Pure report types, log summarization, and text formatting |
| `main.blood` | Argument parsing, file IO, output, and exit codes |
| `stats_tests.blood` | Unit tests plus command tests with `MemFs` and `TempDir` |

Keep the manifest minimal. There are no dependencies, no C sources, and no `ffi` block because every service comes from `std`; the default local capability rules allow the package's own `main` and tests to use `Env`, `Fs`, and `Stdio`.

```blood title="package.blood"
Package {
    name: "logstats"
    version: "0.1.0"
    entry: "logstats.main"
}
```

Define the exit codes before writing code so callers and tests agree on them:

| Code | Meaning |
|---|---|
| `0` | The report printed successfully |
| `1` | The file could not be read as UTF-8, or stdout could not be written |
| `2` | Bad arguments, including a missing file operand or unknown option |

Avoid `std.os.exit(1)`. It needs `std.os.Libc`, which is raw C access outside `Host` and requires an `ffi` block; returning a `u8` from `main` runs normal scope cleanup, stays testable, and keeps the package std-only.

## Write the core analysis module

Put the counting logic in `stats.blood` with no services or failures. `text.lines()` splits on line endings, `trim()` removes surrounding whitespace, and `std.text.find` locates the first space between the level and the rest of the line. A missing space fails `NotFound`, and `??` turns that into the line length, so a line containing only `INFO` is still classified as a line.

```blood title="stats.blood"
namespace logstats

/// Counts of log lines by level.
@derive(std.Json, std.Eq, Copy)
pub struct Report {
    pub total: u64,
    pub info: u64,
    pub warn: u64,
    pub error: u64,
    pub other: u64,
}

/// Counts non-empty lines, classifying the first word as INFO, WARN, or ERROR.
pub fn summarize(text: str) -> Report {
    let total: u64 = 0
    let info: u64 = 0
    let warn: u64 = 0
    let error: u64 = 0
    let other: u64 = 0
    for line in text.lines() {
        let t: str = line.trim()
        if !t.is_empty() {
            total += 1
            let sp: u64 = std.text.find(t, " ") ?? t.len()
            let level: str = t[0..sp]
            if level.eq_ignore_ascii_case("INFO") {
                info += 1
            } else if level.eq_ignore_ascii_case("WARN") {
                warn += 1
            } else if level.eq_ignore_ascii_case("ERROR") {
                error += 1
            } else {
                other += 1
            }
        }
    }
    Report { total, info, warn, error, other }
}

/// One-line human summary ending in a newline.
pub fn format_text(r: Report) -> str {
    "total=${r.total} info=${r.info} warn=${r.warn} error=${r.error} other=${r.other}\n"
}
```

`Report` derives `std.Json` for the JSON mode, `std.Eq` for direct comparison in tests, and `Copy` because it is five integers. `level.eq_ignore_ascii_case(...)` compares ASCII case-insensitively without allocating, so `info`, `Info`, and `INFO` all count the same, while a line such as `DEBUG trace` falls into `other`. Blank lines and whitespace-only lines are skipped because they do not represent log records. Keeping this file free of `needs` and `fails` means `summarize` can be tested directly and reused from any entry point.

## Wire the command-line entry

`main.blood` parses `[--json] <file>` and `--help`, calls `execute`, and returns an exit code. `std.os.args()` returns a `Vec<str>` that starts at the first user argument, not the program name, so `args[0]` is `"--json"` or the path. `std.sys.Fs.read_text` fails both `std.sys.IoError` and `std.Malformed`, so the catch block names both.

```blood title="main.blood"
namespace logstats

/// Prints a usage error to stderr and returns the bad-arguments exit code.
priv fn usage_error(message: str) -> u8 needs { std.sys.Stdio } {
    std.sys.Stdio.eprintln(message)
    2
}

/// Prints the usage line to stdout and returns success.
priv fn print_help() -> u8 needs { std.sys.Stdio } {
    try {
        std.sys.Stdio.write_out("usage: logstats [--json] <file>\n")?
        0
    } catch {
        std.sys.IoError { .. } => 1,
    }
}

/// Reads the log at `path`, prints a text or JSON report, and returns an exit code.
pub fn execute(path: str, as_json: bool) -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    let text: str = try {
        std.sys.Fs.read_text(path)?
    } catch {
        std.sys.IoError { .. } => {
            std.sys.Stdio.eprintln("logstats: $path: cannot read")
            return 1
        },
        std.Malformed { .. } => {
            std.sys.Stdio.eprintln("logstats: $path: not UTF-8")
            return 1
        },
    }
    let report: Report = summarize(text)
    let out: str = if as_json { std.json.encode<Report>(report) } else { format_text(report) }
    try {
        std.sys.Stdio.write_out(out)?
        if as_json { std.sys.Stdio.write_out("\n")? }
        0
    } catch {
        std.sys.IoError { kind, .. } => {
            std.sys.Stdio.eprintln("logstats: write failed: $kind")
            1
        },
    }
}

/// Parses `[--json] <file>` and runs the report.
pub fn run(args: Vec<str>) -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    let as_json: bool = false
    let path: str = ""
    let have_path: bool = false
    for arg in args {
        if arg == "--help" || arg == "-h" {
            return print_help()
        } else if arg == "--json" {
            as_json = true
        } else if arg.starts_with("-") {
            return usage_error("logstats: unknown option: $arg")
        } else if have_path {
            return usage_error("logstats: too many arguments")
        } else {
            path = arg.clone()
            have_path = true
        }
    }
    if !have_path {
        return usage_error("usage: logstats [--json] <file>")
    }
    execute(path, as_json)
}

/// Program entry: reads process arguments and returns an exit code.
pub fn main() -> u8 needs { std.sys.Env, std.sys.Fs, std.sys.Stdio } {
    run(std.os.args())
}
```

`run` keeps the process separate from the parser: it takes `Vec<str>` explicitly, so tests can pass literal argument vectors without touching the environment. `main` only asks `Env` for `std.os.args()` and forwards the result. `std.sys.Stdio.write_out` writes bytes without adding a newline, so text mode uses `format_text`'s newline and JSON mode appends one explicitly. `eprintln` adds its own newline and cannot fail, which is why usage and error messages use it.

`path = arg.clone()` is required because `arg` is borrowed from `args`; storing a view beyond the loop would outlive the borrow or need an owned `str`. `execute` catches `IoError` and `Malformed` separately so a missing file and a non-UTF-8 file both exit `1` with a readable message instead of reaching the default `blood failure:` output. A failed write to stdout is also caught and reported on stderr with exit `1`.

:::trap args()[0] is the first real argument
`std.os.args()` already omits the program name, so `args[0]` is the first thing the user typed, not the executable path. `std.sys.Stdio.write_out` writes bytes without adding a newline, so both text and JSON output must supply their own; `eprintln` adds one and cannot fail. Keep usage errors on stderr with exit code `2` so scripts can tell bad arguments from a failed read (`1`).
:::

## Test with MemFs, Stdio.Capture, and TempDir

`stats_tests.blood` covers the pure logic and the full command path. `provide { std.sys.MemFs, std.sys.Stdio.Capture }` swaps both the filesystem and standard streams for in-memory layers; each `provide` block starts with fresh state, so tests that expect different captured stderr or stdout need separate blocks. `std.sys.Env.Test` supplies arguments for `main()`, and a final test uses a real `std.r#test.TempDir` to exercise the machine filesystem.

```blood title="stats_tests.blood"
namespace logstats

test "summarize counts levels and ignores blank lines" {
    let r = summarize("INFO started\nWARN slow\n\nERROR failed\nINFO done\n")
    assert r == Report { total: 4, info: 2, warn: 1, error: 1, other: 0 }
}

test "a level with no message still counts" {
    assert summarize("INFO\nWARN\n") == Report { total: 2, info: 1, warn: 1, error: 0, other: 0 }
}

test "summarize puts unknown levels in other" {
    assert summarize("DEBUG trace\nplain line\n") == Report { total: 2, info: 0, warn: 0, error: 0, other: 2 }
}

test "run prints a text report from MemFs" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("/app.log", "INFO one\nWARN two\nERROR three\n")?
        let args: Vec<str> = ["/app.log"]
        assert run(args) == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "total=3 info=1 warn=1 error=1 other=0\n"
        assert std.sys.Stdio.Capture.stderr_text()? == ""
    }
}

test "run --json prints a Report that round-trips" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("/app.log", "INFO one\nERROR two\n")?
        let args: Vec<str> = ["--json", "/app.log"]
        assert run(args) == 0
        let r: Report = std.json.decode<Report>(std.sys.Stdio.Capture.stdout_text()?.trim())?
        assert r == Report { total: 2, info: 1, warn: 0, error: 1, other: 0 }
    }
}

test "missing arguments return exit code 2 and print usage" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        let args: Vec<str> = []
        assert run(args) == 2
        assert std.sys.Stdio.Capture.stdout_text()? == ""
        assert std.sys.Stdio.Capture.stderr_text()? == "usage: logstats [--json] <file>\n"
    }
}

test "unknown options return exit code 2 in a fresh capture" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        let args: Vec<str> = ["--verbose"]
        assert run(args) == 2
        assert std.sys.Stdio.Capture.stderr_text()? == "logstats: unknown option: --verbose\n"
    }
}

test "help prints usage to stdout and exits 0" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        let args: Vec<str> = ["--help"]
        assert run(args) == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "usage: logstats [--json] <file>\n"
        assert std.sys.Stdio.Capture.stderr_text()? == ""
    }
}

test "a missing file returns exit code 1" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        let args: Vec<str> = ["/missing.log"]
        assert run(args) == 1
        assert std.sys.Stdio.Capture.stdout_text()? == ""
        assert std.sys.Stdio.Capture.stderr_text()? == "logstats: /missing.log: cannot read\n"
    }
}

test "main reads arguments from Env" {
    provide { std.sys.Env.Test, std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.Env.Test.push_arg("/app.log")
        std.sys.write_text("/app.log", "WARN one\n")?
        assert main() == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "total=1 info=0 warn=1 error=0 other=0\n"
    }
}

test "run reads a log from a real temporary directory" {
    provide { std.sys.SystemFs, std.sys.SystemEnv, std.sys.Stdio.Capture } {
        let dir: std.r#test.TempDir = std.r#test.TempDir.with_prefix("logstats")?
        defer std.r#test.TempDir.close_quiet(move dir)
        let path: str = dir.join("app.log")?
        std.sys.write_text(path, "INFO from disk\nERROR broken\n")?
        let args: Vec<str> = [path]
        assert run(args) == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "total=2 info=1 warn=0 error=1 other=0\n"
    }
}
```

`MemFs` starts empty and uses `/`-separated paths, so `std.sys.write_text("/app.log", ...)` creates the file in memory and `Fs.read_text` reads it back without system calls. `Stdio.Capture.stdout_text()` and `stderr_text()` return captured text and fail `std.Malformed` if the bytes are not valid UTF-8, which is why the tests use `?`. The JSON test decodes the printed line back into `Report` and compares values instead of matching one serializer's exact spacing. The unknown-option test sits in its own `provide` block because a capture layer is stateful inside its block; if it shared a block with the missing-argument case, the stderr from the first run would still be there.

`std.r#test.TempDir` is linear and must be consumed exactly once. `TempDir.with_prefix("logstats")` creates a private directory under the resolved temporary root, `dir.join("app.log")` builds a safe child path, and `defer std.r#test.TempDir.close_quiet(move dir)` removes the tree on every structured exit. Keep the `defer` immediately after creation so a failed `write_text` or `assert` does not leak the directory.

## Build, run, and upgrade to cli.Command

The inner loop is `blood test` and `blood check`. Once the tests pass, run the program with arguments after `--` and build a release binary with the package entry and `-o`:

```bash title="Terminal"
blood check
blood test
blood test -k json
blood build logstats.main -o ./logstats
```

Create a small sample log to see the output, then run both the built binary and `blood run` with arguments after `--`:

```bash title="Terminal"
printf 'INFO started\nWARN slow request\nERROR disk full\n' > sample.log
blood run logstats.main -- sample.log
blood run logstats.main -- --json sample.log
./logstats --json sample.log
```

The text run prints `total=3 info=1 warn=1 error=1 other=0`, and the JSON run prints `{"total":3,"info":1,"warn":1,"error":1,"other":0}` followed by a newline. Exit codes line up with the contract: `./logstats` with no argument prints usage to stderr and returns `2`, `./logstats missing.log` prints `logstats: missing.log: cannot read` and returns `1`, and a successful run returns `0`. Remember that `blood test` exits `2` when its filters match zero tests, so keep the test names stable when using `-k`.

Common pitfalls in this shape are worth checking directly. `std.os.args()` already omits the program name, so using `args[1]` to skip the executable loses the first real argument. `std.sys.Fs.read_text` fails both `IoError` and `Malformed`; catching only `IoError` leaves non-UTF-8 files as an uncaught failure. `blood test` and `blood run` use different modes: `blood run` defaults to a dev build, while `blood test --release` and `blood build` optimize; benchmark or measure with the build mode you ship. If you move `main.blood` into a `src/` folder, update `package.blood` with `src: "src"` or keep the scaffold's root layout and `entry: "logstats.main"`.

### Upgrade path with @derive(cli.Command)

The hand-written parser is small, but `@derive(cli.Command)` gives typed fields, generated `--help`, usage errors, and consistent exit codes for larger tools. `cli` is part of `std`, so no dependency or FFI setup is required. Add a `LogCli` struct and let `main` parse it; the rest of the project, including `execute`, stays unchanged.

```blood title="src/cli.blood"
@derive(cli.Command)
pub struct LogCli {
    @cli.Command(help: "Print the report as JSON")
    json: bool,
    @cli.Command(positional: true, help: "Log file to read")
    path: str,
}

pub fn main() -> u8 needs { std.sys.Env, std.sys.Fs, std.sys.Stdio } {
    let c: LogCli = try {
        cli.parse<LogCli>(std.os.args())?
    } catch {
        u => return cli.report(u),
    }
    execute(c.path, c.json)
}
```

`json: bool` becomes a `--json` flag, and `path` with `positional: true` becomes the single positional argument. `cli.parse<LogCli>(std.os.args())` returns `LogCli` or fails `cli.Usage`; `cli.report(u)` prints help to stdout with exit code `0`, or a usage error to stderr with exit code `2`, and needs only `std.sys.Stdio`. Keep `main`'s `needs` row limited to what it calls: `Env` for `std.os.args()`, `Fs` and `Stdio` for `execute`. If you use `cli.run` or `cli.parse_self` instead, those helpers read the process command line through `std.sys.Process` and add Process to the needs row.

For package setup, the `cli.Command` derive needs no `deps` entry because `cli` ships in `std`; keep `entry: "logstats.main"` in `package.blood` and keep the generated struct in the same package. If you later add real dependencies, `blood pkg add NAME` updates `deps` and prints any required capabilities or grants; `cli` itself never requires one.

:::exercise Add a strict mode
Add a `--strict` option to the std-only version of `logstats`. When `--strict` is present and `Report.other > 0`, print the report normally, then return exit code `3`; with no unknown levels, return `0`. Update `run` to parse `--strict`, update `execute` to take the flag, and add one test that returns `3` and one that returns `0` using separate `provide` blocks.

:::answer
Change `execute` to accept `strict: bool` and check `report.other` after printing:

```blood
pub fn execute(path: str, as_json: bool, strict: bool) -> u8
    needs { std.sys.Fs, std.sys.Stdio } {
    let text: str = try {
        std.sys.Fs.read_text(path)?
    } catch {
        std.sys.IoError { .. } => {
            std.sys.Stdio.eprintln("logstats: $path: cannot read")
            return 1
        },
        std.Malformed { .. } => {
            std.sys.Stdio.eprintln("logstats: $path: not UTF-8")
            return 1
        },
    }
    let report: Report = summarize(text)
    let out: str = if as_json { std.json.encode<Report>(report) } else { format_text(report) }
    try {
        std.sys.Stdio.write_out(out)?
        if as_json { std.sys.Stdio.write_out("\n")? }
        if strict && report.other > 0 { 3 } else { 0 }
    } catch {
        std.sys.IoError { kind, .. } => {
            std.sys.Stdio.eprintln("logstats: write failed: $kind")
            1
        },
    }
}
```

Add `let strict: bool = false` before the loop in `run`, add `else if arg == "--strict" { strict = true }` before the `arg.starts_with("-")` branch, and end with `execute(path, as_json, strict)`. The tests check both outcomes and that the report still prints in strict mode:

```blood
test "strict returns 3 when unknown levels appear" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("/app.log", "DEBUG skipped\nINFO kept\n")?
        let args: Vec<str> = ["--strict", "/app.log"]
        assert run(args) == 3
        assert std.sys.Stdio.Capture.stdout_text()? == "total=2 info=1 warn=0 error=0 other=1\n"
    }
}

test "strict returns 0 when every level is known" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("/app.log", "INFO one\nERROR two\n")?
        let args: Vec<str> = ["--strict", "/app.log"]
        assert run(args) == 0
    }
}
```

`report` is `Copy`, so printing it through `std.json.encode` or `format_text` leaves it available for the `report.other` check. Return `3` after the write succeeds so CI can still inspect the report while treating unknown levels as a distinct failure. If you upgrade to `cli.Command`, add `@cli.Command(help: "Fail when unknown levels appear") strict: bool` to `LogCli` and pass `c.strict` to `execute`.
:::
:::

## What comes next

Next, add persistence and an HTTP boundary in [Capstone: Build a JSON API and web service](capstone-json-api.html). For the details behind `main`, arguments, environment, and exit codes, read [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html), and for service replacement in tests, read [Deterministic tests with services and MemFs](deterministic-tests-services.html).
