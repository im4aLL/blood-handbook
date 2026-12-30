A function that needs the file system, clock, environment, standard streams, or random bytes declares those services in `needs { ... }`. A test supplies a layer with `provide { ... }`, so the same code can run against memory, a fixed clock, and captured output instead of the machine. This lesson shows the standard test layers, the difference between fresh-per-`provide` state and stateless layers, and how to test file code without leaving anything behind.

## Services make tests deterministic

Production code names the service, not the implementation:

```blood title="src/page_size.blood"
namespace demo

pub fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

pub fn page_size_from_env() -> u64 needs { std.sys.Env } {
    std.num.parse_u64(std.sys.Env.var("PAGE_SIZE") ?? "") ?? 25
}
```

A test root wires a concrete layer with `provide { LAYER } { ... }`. Inside the block, calls to `std.sys.Fs`, `std.sys.Env`, and other needed services resolve to that layer. The same production function runs unchanged against live system layers or test layers.

Some layers hold state and some do not. Stateful layers create fresh state for every `provide` block, including a nested `provide` inside another one; when the inner block exits, the outer state comes back. Stateless layers have no state to reset. This is why `provide { std.sys.MemFs }` starts empty and why a nested `provide { std.sys.Env.Test }` does not see the outer test's variables.

| Layer | Kind | What it does |
|---|---|---|
| `std.sys.MemFs` | Stateful, fresh per provide | In-memory `std.sys.Fs` with files, directories, symlinks, and virtual descriptors. |
| `std.r#test.MemFs.new()` | Owned value | In-memory file system the test holds and mutates directly. |
| `std.sys.Clock.Test` | Stateful, fresh per provide | Clock starting at 0, driven by `advance`, `set_step`, `reset`, `reading`, and `sleep`. Exposes `std.sys.Clock.TestControl`. |
| `std.sys.Clock.Fixed` | Stateless | All-zero clock: `now` 0, `wall` Unix epoch, UTC zone, sleeps return at once. |
| `std.sys.Env.Test` | Stateful, fresh per provide | In-memory environment, arguments, and host name. Exposes `std.sys.Env.TestControl`. |
| `std.sys.Stdio.Capture` | Stateful, fresh per provide | In-memory stdin, stdout, and stderr. Exposes `std.sys.Stdio.CaptureControl`. |
| `std.sys.Stdio.Null` | Stateless | Reads at EOF, discards writes, never a tty. |
| `std.sys.Stdio.BrokenPipe` | Stateless | Stdout writes fail `BrokenPipe`; stderr still accepts lines. |
| `std.sys.Stdio.Full` | Stateless | Stdout writes fail `ENOSPC`; stderr still accepts lines. |
| `std.sys.Random.Fixed` | Stateless | The same fixed byte stream on every call. |
| `std.sys.Fs.Empty` | Stateless | Read-only empty file system: only `/` and `.` exist. |
| `std.tasks.Tasks.Deterministic` | Deterministic scheduler layer | Seeded deterministic scheduling; fibers under `--engine vm`. |

A layer that provides both the service and its control service is enough on its own: `provide { std.sys.Clock.Test }` supplies `std.sys.Clock` and `std.sys.Clock.TestControl`, so calling `std.sys.Clock.Test.advance(...)` inside that block works. Helpers that drive the control service declare `needs { std.sys.Clock.TestControl }` and receive it from the enclosing provide.

## In-memory files with MemFs

The README's page-size example uses `std.sys.MemFs` to keep the test independent of the real disk:

```blood title="src/page_size_tests.blood"
namespace demo

test "read the page size from a file" {
    provide { std.sys.MemFs } {
        std.sys.write_text("page_size.txt", "50\n")?
        assert page_size() == 50u64
    }
}
```

`std.sys.write_text(path, text)` writes UTF-8 text; `std.sys.Fs.write(path, bytes)` writes a `Vec<u8>`. The in-memory layer answers the whole `std.sys.Fs` interface, including `read_text`, `read`, `write`, `list`, `remove`, `remove_tree`, `rename`, `stat`, `exists`, `make_dir_all`, `open`, `read_some`, `read_at`, `write_at`, `size`, and `close`. Relative paths start at `.` and absolute paths start at `/`; both roots exist from the start. Missing entries fail `IoKind.NotFound`, reading a directory fails `IsDir`, and mutations in `Fs.Empty` fail `Denied`.

When you want to hold the file system yourself rather than put it behind a service, `std.r#test.MemFs` is an ordinary value:

```blood title="src/memfs_value_tests.blood"
namespace demo

test "an owned MemFs lists and removes files" {
    let fs = std.r#test.MemFs.new()
    std.r#test.MemFs.make_dir_all(mut fs, "/notes")?
    std.r#test.MemFs.write(mut fs, "/notes/a.txt", std.bytes.of_str("hi"))?
    assert std.r#test.MemFs.read_text(fs, "/notes/a.txt")? == "hi"
    assert std.r#test.MemFs.list(fs, "/notes")?.len() == 1u64
    std.r#test.MemFs.remove_tree(mut fs, "/notes")?
    assert !std.r#test.MemFs.exists(fs, "/notes")?
}
```

Methods that mutate take `mut fs`, so you repeat `mut fs` at the call site. `write` takes `Vec<u8>`, while `read_text` returns `str` and can fail `std.Malformed`. `list` returns `Vec<std.sys.DirEntry>`, and `remove_tree` removes a directory and everything below it. The owned type also exposes `read`, `read_into`, `stat`, `remove`, `rename`, `exchange`, `create_dir`, `make_dir_all`, `exists`, `read_link`, `resolve`, and `symlink`.

:::tip Choose MemFs or TempDir based on what you are testing

Use `std.sys.MemFs` for logic, parsing, error paths, and virtual file descriptors. It is fast, parallel-safe, and fresh on every `provide`. Use a real temporary directory with `TempDir` when the test needs operating-system behavior that memory does not model, such as permissions, symlink handling, atomic rename on a real volume, durability, or cooperation with an external tool. Do not hand-roll `/tmp/...` paths in tests; `TempDir` gives you a canonical checked directory and cleanup.

:::

## Scratch directories with TempDir

`std.r#test.TempDir` is a linear handle to a directory created under the resolved temp root (`TMPDIR` on POSIX, or `TEMP`/`TMP`/`TMPDIR` on Windows). Because it is linear, each handle is consumed exactly once by `close` or `keep`, so a test cannot forget the directory by accident.

| Call | Effect |
|---|---|
| `TempDir.new()` | Creates a directory named `.tmp.blood-tmp-<pid>-<n>` under the temp root. Needs `Env` and `Fs`. |
| `TempDir.with_prefix(prefix)` | Same, with `.prefix.blood-tmp-...` in the name. |
| `TempDir.new_in(base, prefix)` | Creates under an existing absolute directory `base`; fails `Invalid` for a bad prefix, `NotFound` for a missing base, and `NotDir` if base is not a directory. |
| `TempDir.path(t)` | Owned copy of the canonical directory path. |
| `TempDir.join(t, rel)` | Joins a relative path inside the directory; rejects empty, absolute, NUL, and `..` components with `Invalid`. |
| `TempDir.close(move t)` | Checks the path is still the directory this process made, then removes the whole tree. |
| `TempDir.close_quiet(move t)` | Calls `close` and drops any failure; useful with `defer`. |
| `TempDir.keep(move t)` | Consumes the handle without removing anything and returns the canonical path, for a caller that removes it later. |

A real-file test provides `std.sys.SystemFs` and `std.sys.SystemEnv` explicitly, then defers `close_quiet` so a structured failure still cleans up:

```blood title="src/temp_dir_tests.blood"
namespace demo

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

Under `blood test`, the runner gives each native `HostEffectful` test a dedicated temporary root and removes it when the test finishes, so a directory created there is reclaimed even if a failed `assert` or trap skips `defer`. A custom base passed to `new_in` outside that root only gets the structured cleanup from `defer`. `keep` is the escape hatch for a test that wants the directory to survive for inspection:

```blood
let dir = std.r#test.TempDir.with_prefix("case")?
let kept: str = std.r#test.TempDir.keep(move dir)
std.sys.Fs.remove_tree(kept)?
```

That fragment runs inside a test or provide block with `std.sys.SystemFs` and `std.sys.SystemEnv` in scope.

MemFs and TempDir work together on POSIX hosts, but `MemFs` uses POSIX path normalization while `TempDir` joins under the host flavor; on Windows their canonical spellings differ, so tests that create a `TempDir` on `MemFs` should guard on the target OS or use `SystemFs`.

## Clock, env, stdio, random, and tasks

`std.sys.Clock.Fixed` is the simplest clock: every reading is zero and sleeps return at once. Use it for code that only needs a clock to exist.

```blood title="src/clock_tests.blood"
namespace demo

test "fixed clock starts at zero" {
    provide { std.sys.Clock.Fixed } {
        assert std.sys.Clock.now() == 0u64
        assert std.sys.Clock.wall().ns == 0i64
    }
}
```

`std.sys.Clock.Test` adds control. It starts at `0`, `now` and `wall` share one saturating nanosecond counter, and `sleep(d)` advances the counter immediately. `advance(d)` adds to the reading, `set_step(d)` makes each later `now` or `wall` add `d` after returning, `reset()` returns to zero, and `reading()` peeks without stepping:

```blood title="src/test_clock_tests.blood"
namespace demo

test "Clock.Test advances only when driven" {
    provide { std.sys.Clock.Test } {
        assert std.sys.Clock.now() == 0u64
        std.sys.Clock.Test.advance(std.time.nanos(5u64))
        assert std.sys.Clock.now() == 5u64
        std.sys.Clock.sleep(std.time.seconds(1i64))
        assert std.sys.Clock.now() == 1_000_000_005u64
        std.sys.Clock.Test.reset()
        assert std.sys.Clock.Test.reading() == 0u64
    }
}
```

`std.sys.Env.Test` starts empty with host name `"test-host"`. Seed variables with `set`, `set_bytes`, and `unset`; seed arguments with `push_arg`, `push_arg_bytes`, and `clear_args`; change the host name with `set_hostname`; count variables with `var_count`. Reads go through the ordinary `std.sys.Env.var`, `arg`, `hostname`, and related operations:

```blood title="src/test_env_tests.blood"
namespace demo

test "Env.Test isolates nested provides" {
    provide { std.sys.Env.Test } {
        std.sys.Env.Test.set("MODE", "outer")
        assert std.sys.Env.var("MODE") == .Some("outer")
        provide { std.sys.Env.Test } {
            assert std.sys.Env.var("MODE") == .None
            std.sys.Env.Test.push_arg("--fast")
            assert std.sys.Env.arg(0) == .Some("--fast")
        }
        assert std.sys.Env.arg(0) == .None
    }
}
```

`std.sys.Stdio.Capture` feeds standard input and records standard output and standard error. `feed` and `feed_text` append input; `read_in` consumes it; `stdin_left` reports unread bytes. `stdout_bytes`, `stderr_bytes`, `stdout_text`, and `stderr_text` snapshot output without draining; `clear_stdout` and `clear_stderr` reset it; `set_tty` controls what `is_tty` answers. Text reads fail `Malformed` on invalid UTF-8, while the byte readers preserve it. `Stdio.Null`, `Stdio.BrokenPipe`, and `Stdio.Full` are the stateless fault layers for commands that ignore output, write to a closed pipe, or hit a full disk.

```blood title="src/capture_tests.blood"
namespace demo

test "captured stdio reads input and records output" {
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

`std.sys.Random.Fixed` has no state: every `bytes(n)` call returns the first `n` bytes of the same SplitMix64 stream from seed 0, eight bytes a word, high byte first. Two calls return identical bytes, which makes test ids and draws stable; if a test needs a stream that moves on between calls, use a layer with state. `std.sys.Fs.Empty` is the stateless empty file system: `/` and `.` are empty directories, other reads fail `NotFound`, and every mutation fails `Denied`.

```blood title="src/stateless_layer_tests.blood"
namespace demo

test "fixed random and empty fs are stateless" {
    provide { std.sys.Random.Fixed } {
        let a = std.sys.Random.bytes(8u64)?
        let b = std.sys.Random.bytes(8u64)?
        assert a == b
    }
    provide { std.sys.Fs.Empty } {
        assert std.sys.Fs.exists("/")?
        assert !std.sys.Fs.exists("/data")?
    }
}
```

`std.tasks.Tasks.Deterministic` is a pure deterministic scheduler layer. Under `--engine vm` each `fork` is a fiber, `std.tasks.sleep` waits in virtual time, and the same seed replays the same interleaving. Natively, deterministic forks run inline on the calling thread, `width()` is 1, and `carrier_limit()` is 64. The README's race example relies on virtual time, so run it with the VM engine to make the shorter sleep win reliably:

```blood title="src/race_tests.blood"
namespace demo

test "the faster replica responds first" {
    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            { std.tasks.sleep(std.time.millis(40))?; "primary" },
            { std.tasks.sleep(std.time.millis(10))?; "replica" },
        }
        assert source == "replica"
    }
}
```

```bash title="Terminal"
blood test --engine vm -k "faster replica"
```

Without `--engine vm`, forks run inline and the first race arm can win before the shorter sleep matters. The [concurrency lessons](tasks-structured-scopes.html) cover scopes, racing, and virtual time in more detail.

:::trap Fresh state is per provide, not per test

A stateful layer is constructed once for each `provide` block that names it. If you need a clean clock, environment, or MemFs mid-test, open a new nested `provide` instead of assuming a reset. A `provide { std.sys.Clock.Fixed }` inside a test does not affect another test because tests do not share the outer block.

:::

## Capabilities in tests

`package.blood` can restrict host access with `caps` and widen what tests may use with `test_caps`. The `caps` list bounds what the package may `provide` and what its `main` functions may need; `test_caps` adds the ceilings available to its tests. A fetched package gets no capabilities unless its `Dep.caps` and any `Grant` allow them, and its own manifest can only ask for less. In a Greenfield project, setting a tight `caps` and a matching or wider `test_caps` keeps tests honest about which host services they exercise:

```blood title="package.blood"
Package {
    name: "app"
    entry: "app.main"
    caps: [.Fs, .Env]
    test_caps: [.Fs, .Env, .Clock, .Random, .Scheduler]
}
```

If a test provides `std.sys.Clock.Test` or `std.tasks.Tasks.Deterministic` while `caps` omits `.Clock` or `.Scheduler`, the test still runs under `test_caps`. Tests that stay pure, or provide only `MemFs` and `Clock.Fixed`, need no extra host capability. `std.perf.now_ns()` and `dbg` need no capability entry.

:::exercise A deterministic stamp test

Write a `write_stamp(path: str) -> str` function that reads `std.sys.Clock.now()`, writes `"at <now>"` with `std.sys.write_text`, and returns the text. Test it with `provide { std.sys.MemFs, std.sys.Clock.Test }` after advancing the test clock by two seconds. Then check the written file with `std.sys.Fs.read_text`.

:::answer Show the function and test

```blood title="src/stamp_tests.blood"
namespace demo

fn write_stamp(path: str) -> str needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError } {
    let now: u64 = std.sys.Clock.now()
    let text = "at $now"
    std.sys.write_text(path, text)?
    text
}

test "stamp uses the test clock and memory files" {
    provide { std.sys.MemFs, std.sys.Clock.Test } {
        std.sys.Clock.Test.advance(std.time.seconds(2i64))
        let text = write_stamp("stamp.txt")?
        assert text == "at 2000000000"
        assert std.sys.Fs.read_text("stamp.txt")? == text
    }
}
```

`Clock.Test` starts at zero; advancing by two seconds makes `Clock.now()` return `2000000000`. `write_stamp` needs `Fs` and `Clock`, both provided lexically by the test. The `MemFs` layer starts empty, so `"stamp.txt"` exists only for this test and does not leave a file on disk.

:::
:::

## What comes next

You can now replace the file system, clock, environment, standard streams, random source, and scheduler with deterministic test layers, and you know when to use `MemFs` versus a real `TempDir`. Continue with [Model checking with verify](model-checking-verify.html) to check every reachable state of a state machine, then [Pools and deterministic scheduling](pools-deterministic-scheduling.html) for bounded parallel work and deterministic task schedules. For a complete CLI that uses `MemFs` and real temporary files, see the [command-line capstone](capstone-cli.html).
