Build `logstats`, a std-only CLI that counts log lines by level (INFO, WARN, ERROR, other) and prints a text summary or JSON.

## 1. Create the package and exit-code contract

```bash title="Terminal"
blood new logstats
cd logstats
```

| File | Role |
|---|---|
| `package.blood` | Package name, version, entry |
| `stats.blood` | Pure `Report`, `summarize`, `format_text` |
| `main.blood` | Arg parsing, file IO, output, exit codes |
| `stats_tests.blood` | Unit, `MemFs`, `Stdio.Capture`, and `TempDir` tests |

```blood title="package.blood"
Package {
    name: "logstats"
    version: "0.1.0"
    entry: "logstats.main"
}
```

| Exit code | Meaning |
|---|---|
| `0` | Report printed |
| `1` | Unreadable / non-UTF-8 file, or stdout write error |
| `2` | Bad args, missing operand, unknown option |

Return a `u8` from `main` instead of calling `std.os.exit` (which requires `std.os.Libc` and an `ffi` block).

## 2. Write the pure analysis module

`stats.blood` has no `needs` or `fails`: `summarize` skips blank lines, extracts the first word with `std.text.find`, and compares case-insensitively.

```blood title="stats.blood"
namespace logstats

@derive(std.Json, std.Eq, Copy)
pub struct Report {
    pub total: u64,
    pub info: u64,
    pub warn: u64,
    pub error: u64,
    pub other: u64,
}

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
            if level.eq_ignore_ascii_case("INFO") { info += 1 }
            else if level.eq_ignore_ascii_case("WARN") { warn += 1 }
            else if level.eq_ignore_ascii_case("ERROR") { error += 1 }
            else { other += 1 }
        }
    }
    Report { total, info, warn, error, other }
}

pub fn format_text(r: Report) -> str {
    "total=${r.total} info=${r.info} warn=${r.warn} error=${r.error} other=${r.other}\n"
}
```

## 3. Wire file I/O and output

`execute` catches both `std.sys.IoError` and `std.Malformed` from `std.sys.Fs.read_text`.

```blood title="main.blood"
namespace logstats

priv fn usage_error(message: str) -> u8 needs { std.sys.Stdio } {
    std.sys.Stdio.eprintln(message)
    2
}

priv fn print_help() -> u8 needs { std.sys.Stdio } {
    try {
        std.sys.Stdio.write_out("usage: logstats [--json] <file>\n")?
        0
    } catch {
        std.sys.IoError { .. } => 1,
    }
}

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
```

## 4. Parse arguments and add `main`

`run` accepts `Vec<str>` so tests avoid touching the process environment. `path = arg.clone()` is needed because `arg` is borrowed from `args`.

```blood title="main.blood"
pub fn run(args: Vec<str>) -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    let as_json: bool = false
    let path: str = ""
    let have_path: bool = false
    for arg in args {
        if arg == "--help" || arg == "-h" { return print_help() }
        else if arg == "--json" { as_json = true }
        else if arg.starts_with("-") { return usage_error("logstats: unknown option: $arg") }
        else if have_path { return usage_error("logstats: too many arguments") }
        else { path = arg.clone(); have_path = true }
    }
    if !have_path { return usage_error("usage: logstats [--json] <file>") }
    execute(path, as_json)
}

pub fn main() -> u8 needs { std.sys.Env, std.sys.Fs, std.sys.Stdio } {
    run(std.os.args())
}
```

:::trap args()[0] is the first real argument
`std.os.args()` omits `argv[0]`. `write_out` adds no trailing newline, so append `\n` yourself; `eprintln` adds one and cannot fail.
:::

## 5. Test pure logic and command paths

Pure unit tests call `summarize` directly:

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
```

Command tests swap in `MemFs` and `Stdio.Capture`. Use a fresh `provide` block per capture test so stderr/stdout do not accumulate:

```blood title="stats_tests.blood"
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

test "missing arguments return exit code 2" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        let args: Vec<str> = []
        assert run(args) == 2
        assert std.sys.Stdio.Capture.stdout_text()? == ""
        assert std.sys.Stdio.Capture.stderr_text()? == "usage: logstats [--json] <file>\n"
    }
}

test "unknown options return exit code 2" {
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
```

Test `main()` with `Env.Test` and real disk I/O with linear `TempDir` (always `defer close_quiet(move dir)` immediately):

```blood title="stats_tests.blood"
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

## 6. Build and run

```bash title="Terminal"
blood check
blood test
blood test -k json
blood build logstats.main -o ./logstats
```

```bash title="Terminal"
printf 'INFO started\nWARN slow request\nERROR disk full\n' > sample.log
blood run logstats.main -- sample.log
blood run logstats.main -- --json sample.log
./logstats --json sample.log
```

`blood run` defaults to dev mode; `blood test --release` and `blood build` optimize. `blood test` exits `2` when `-k` matches zero tests.

## Optional: upgrade to `@derive(cli.Command)`

`cli` ships in `std` (no deps or FFI). Replace the hand-written parser with `LogCli` while keeping `execute` unchanged:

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

`cli.report(u)` prints help (`0`) or usage errors (`2`) using `Stdio`. Using `cli.run` / `cli.parse_self` adds `std.sys.Process` to `needs`.

:::exercise Add a strict mode
Add `--strict` to `logstats`. When set and `Report.other > 0`, print the report and return exit code `3`; otherwise return `0`. Add tests for both outcomes.

:::answer
Update `execute` to take `strict: bool` and return `if strict && report.other > 0 { 3 } else { 0 }` after printing:

```blood
pub fn execute(path: str, as_json: bool, strict: bool) -> u8
    needs { std.sys.Fs, std.sys.Stdio } {
    let text: str = try {
        std.sys.Fs.read_text(path)?
    } catch {
        std.sys.IoError { .. } => { std.sys.Stdio.eprintln("logstats: $path: cannot read"); return 1 },
        std.Malformed { .. } => { std.sys.Stdio.eprintln("logstats: $path: not UTF-8"); return 1 },
    }
    let report: Report = summarize(text)
    let out: str = if as_json { std.json.encode<Report>(report) } else { format_text(report) }
    try {
        std.sys.Stdio.write_out(out)?
        if as_json { std.sys.Stdio.write_out("\n")? }
        if strict && report.other > 0 { 3 } else { 0 }
    } catch {
        std.sys.IoError { kind, .. } => { std.sys.Stdio.eprintln("logstats: write failed: $kind"); 1 },
    }
}
```

Add `let strict: bool = false` and `else if arg == "--strict" { strict = true }` in `run`, then test both outcomes:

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
:::
:::

## What comes next

Continue with [Capstone: Build a JSON API and web service](capstone-json-api.html), [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html), or [Deterministic tests with services and MemFs](deterministic-tests-services.html).
