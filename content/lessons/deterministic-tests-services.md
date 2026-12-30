Functions declare `needs { ... }` for host services; tests supply deterministic layers with `provide { ... }`. Stateful layers start fresh for every `provide` block, leaving no disk, clock, or env leaks between tests.

## Standard test layers

| Layer | Kind | Behavior |
|---|---|---|
| `std.sys.MemFs` | Stateful | In-memory `Fs` (files, dirs, symlinks, virtual fds). |
| `std.r#test.MemFs.new()` | Owned value | In-memory `Fs` held and mutated directly. |
| `std.sys.Clock.Test` | Stateful | Starts at 0; `advance`, `set_step`, `reset`, `reading`, `sleep` (`Clock.TestControl`). |
| `std.sys.Clock.Fixed` | Stateless | All-zero clock; sleeps return immediately. |
| `std.sys.Env.Test` | Stateful | In-memory env, args, hostname (`Env.TestControl`). |
| `std.sys.Stdio.Capture` | Stateful | Captures stdout/stderr and feeds stdin (`Stdio.CaptureControl`). |
| `std.sys.Stdio.Null` | Stateless | EOF reads, discarded writes, never a tty. |
| `std.sys.Stdio.BrokenPipe` | Stateless | Stdout writes fail `BrokenPipe`; stderr still accepts lines. |
| `std.sys.Stdio.Full` | Stateless | Stdout writes fail `ENOSPC`; stderr still accepts lines. |
| `std.sys.Random.Fixed` | Stateless | Identical SplitMix64 stream from seed 0 on every call. |
| `std.sys.Fs.Empty` | Stateless | Read-only empty fs (`/` and `.` exist; mutations fail `Denied`). |
| `std.tasks.Tasks.Deterministic` | Scheduler | Seeded deterministic scheduler (fibers under `--engine vm`). |

- Helpers driving a control service declare `needs { std.sys.Clock.TestControl }` (or matching control service).

## In-memory files with MemFs

```blood
pub fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

test "read page size from memory" {
    provide { std.sys.MemFs } {
        std.sys.write_text("page_size.txt", "50\n")?
        assert page_size() == 50u64
    }
}
```

Or hold an owned `std.r#test.MemFs`:

```blood
test "owned MemFs" {
    let fs = std.r#test.MemFs.new()
    std.r#test.MemFs.make_dir_all(mut fs, "/notes")?
    std.r#test.MemFs.write(mut fs, "/notes/a.txt", std.bytes.of_str("hi"))?
    assert std.r#test.MemFs.read_text(fs, "/notes/a.txt")? == "hi"
    std.r#test.MemFs.remove_tree(mut fs, "/notes")?
    assert !std.r#test.MemFs.exists(fs, "/notes")?
}
```

- Relative paths start at `.`, absolute at `/`. Missing -> `IoKind.NotFound`, reading dir -> `IsDir`, mutating `Fs.Empty` -> `Denied`.

:::tip MemFs vs TempDir
Use `MemFs` for fast, isolated logic and error-path tests. Use `TempDir` only when testing real OS behavior like permissions, symlinks, atomic renames, or external tools.
:::

## Scratch directories with TempDir

`std.r#test.TempDir` is linear: consume it once with `close`, `close_quiet`, or `keep`.

```blood
test "TempDir holds a scratch file" {
    provide { std.sys.SystemFs, std.sys.SystemEnv } {
        let dir = std.r#test.TempDir.with_prefix("demo")?
        defer std.r#test.TempDir.close_quiet(move dir)
        let path = std.r#test.TempDir.join(dir, "note.txt")?
        std.sys.write_text(path, "hi")?
        assert std.sys.Fs.read_text(path)? == "hi"
    }
}
```

- Constructors: `TempDir.new()`, `with_prefix(prefix)`, `new_in(base, prefix)`.
- Ops: `path(t)`, `join(t, rel)` (rejects empty, absolute, NUL, `..`), `close(move t)?`, `close_quiet(move t)`, `keep(move t) -> str`.
- Native `HostEffectful` tests get a runner-managed temp root reclaimed even on traps (custom `new_in` bases rely on `defer`).

## Clock, env, stdio, random, and tasks

```blood
test "Clock.Test advances only when driven" {
    provide { std.sys.Clock.Test } {
        std.sys.Clock.Test.advance(std.time.nanos(5u64))
        assert std.sys.Clock.now() == 5u64
        std.sys.Clock.sleep(std.time.seconds(1i64))
        assert std.sys.Clock.now() == 1_000_000_005u64
        std.sys.Clock.Test.reset()
        assert std.sys.Clock.Test.reading() == 0u64
    }
}
```

```blood
test "Env.Test isolates nested provides" {
    provide { std.sys.Env.Test } {
        std.sys.Env.Test.set("MODE", "outer")
        provide { std.sys.Env.Test } {
            assert std.sys.Env.var("MODE") == .None
            std.sys.Env.Test.push_arg("--fast")
            assert std.sys.Env.arg(0) == .Some("--fast")
        }
        assert std.sys.Env.arg(0) == .None
    }
}
```

```blood
test "captured stdio" {
    provide { std.sys.Stdio.Capture } {
        std.sys.Stdio.Capture.feed_text("hello")
        let buf = std.bytes.Bytes.new()
        assert std.sys.Stdio.read_in(mut buf)? == 5u64
        assert buf.to_str()? == "hello"
        std.sys.Stdio.write_out([111u8, 107u8])?
        assert std.sys.Stdio.Capture.stdout_text()? == "ok"
    }
}
```

```blood
test "faster replica wins under VM" {
    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            { std.tasks.sleep(std.time.millis(40))?; "primary" },
            { std.tasks.sleep(std.time.millis(10))?; "replica" },
        }
        assert source == "replica"
    }
}
// Run with: blood test --engine vm -k "faster replica"
```

- `Stdio.Capture` also offers `feed`, `stdin_left`, `stdout_bytes`, `stderr_bytes`, `stderr_text`, `clear_stdout`, `clear_stderr`, `set_tty`.
- `Random.Fixed` returns the same prefix on every `bytes(n)` call.

:::trap Fresh state is per provide, not per test
Each `provide` block instantiates a new stateful layer. Nest a new `provide` whenever you need a clean clock, env, or `MemFs` mid-test.
:::

## Capabilities in tests

```blood title="package.blood"
Package {
    name: "app"
    entry: "app.main"
    caps: [.Fs, .Env]
    test_caps: [.Fs, .Env, .Clock, .Random, .Scheduler]
}
```

- `test_caps` lets tests provide `Clock.Test` or `Tasks.Deterministic` without widening production `caps`.
- Pure tests, `MemFs`, `Clock.Fixed`, `std.perf.now_ns()`, and `dbg` need no extra capability.

:::exercise A deterministic stamp test
Write `write_stamp(path: str) -> str` reading `std.sys.Clock.now()` and writing `"at $now"` with `std.sys.write_text`. Test it under `MemFs` and `Clock.Test` after advancing 2 seconds.

:::answer Show the function and test
```blood
fn write_stamp(path: str) -> str
    needs { std.sys.Fs, std.sys.Clock }
    fails { std.sys.IoError } {
    let now = std.sys.Clock.now()
    let text = "at $now"
    std.sys.write_text(path, text)?
    text
}

test "stamp uses test clock and memory files" {
    provide { std.sys.MemFs, std.sys.Clock.Test } {
        std.sys.Clock.Test.advance(std.time.seconds(2i64))
        let text = write_stamp("stamp.txt")?
        assert text == "at 2000000000"
        assert std.sys.Fs.read_text("stamp.txt")? == text
    }
}
```

Advancing `Clock.Test` by 2 seconds sets `now()` to `2000000000`, and `MemFs` keeps `"stamp.txt"` in memory.
:::
:::

## What comes next

Next: [Model checking with verify](model-checking-verify.html), [Pools and deterministic scheduling](pools-deterministic-scheduling.html), and the [command-line capstone](capstone-cli.html).
