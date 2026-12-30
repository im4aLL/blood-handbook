Cleanup code should run on the exit path you forgot to write, not only on the happy path. Blood gives you `defer` for work that runs on every structured exit and `errdefer` for work that runs only when the function fails. Linear resources such as file descriptors and temporary directories make the compiler check that something consumes them, and `@budget` makes hidden heap allocations fail a test instead of slowing down a hot path.

This lesson covers `defer` and `errdefer` ordering, closing files and temporary directories, transferring ownership out of a cleanup scope on success, reusing buffers with `clear()` and `truncate()`, `@budget(max_heap_allocs: 0)` test wrappers, `@overflow(wrap)`, and the counters and profiling commands that show where allocations come from.

## Defer and errdefer semantics

`defer action` registers an action that runs when the current scope exits through fallthrough, `return`, `?`, `fail`, `break`, or `continue`. Deferred actions run in reverse registration order, last in first out. Traps, including a failed `assert` and a runtime bounds or overflow check, skip user defers, which is why tests also get a temporary root from the runner and why a process crash cannot be trusted to run cleanup.

`errdefer action` or `errdefer { ... }` registers cleanup that runs only when the scope exits through a failure (`fail` or `?` propagating an error). It does not run on success. An `errdefer` action cannot fail; handle cleanup errors locally, for example with a quiet helper or by discarding the cleanup `Result` with `let _ = try cleanup()`.

```blood
priv fn deferred_log(mut log: Vec<u64>, should_fail: bool) fails { std.NotFound } {
    defer log.push(1)
    defer log.push(2)
    errdefer log.push(3)
    if should_fail { fail std.NotFound {} }
}

test "defer is LIFO and errdefer runs only on failure" {
    let ok: Vec<u64> = []
    deferred_log(mut ok, false)?
    assert ok.len() == 2 && ok[0] == 2 && ok[1] == 1

    let bad: Vec<u64> = []
    let failed: bool = try {
        deferred_log(mut bad, true)?
        false
    } catch {
        std.NotFound { .. } => true,
    }
    assert failed
    assert bad.len() == 3 && bad[0] == 3 && bad[1] == 2 && bad[2] == 1
}
```

On success, `defer log.push(1)` and `defer log.push(2)` run in reverse order and `errdefer` is skipped. On failure, `errdefer log.push(3)` runs first, then the defers in reverse order. A deferred action that itself fails with `?` propagates its failure on a normal exit, while an existing failure wins during unwinding. Returning a linear value through a fallible cleanup is refused with `linear_not_consumed`, so handle cleanup errors locally before transferring a linear value. A `return` or early `?` that jumps out of a defer action is `jump_out_of_defer`.

## Linear resources and ownership transfer

`std.os.Fd` and `std.r#test.TempDir` are linear: they must be consumed exactly once. Leaving one unclosed is `linear_not_consumed`. `defer std.sys.Fs.close_quiet(move fd)` consumes the descriptor on every structured exit and never fails. Use `Fs.close(move fd)?` when you want to observe close errors, and `close_quiet` when cleanup should not mask the function's own result.

```blood
pub fn write_line(path: str, line: str) -> ()
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?
    defer std.sys.Fs.close_quiet(move fd)
    std.sys.Fs.write_all(fd, line)?
}
```

If `open` fails, no descriptor exists and the defer was never registered. If `write_all` fails, `?` leaves the scope through a failure and the defer still closes `fd`. On success, the defer closes it before the function returns. The order matters: register the cleanup immediately after the resource is created, before any fallible call can escape.

The same pattern migrates ownership. `errdefer` is the natural tool when a function should close a resource on failure but return it to the caller on success:

```blood
pub fn open_checked(path: str) -> std.os.Fd
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Read)?
    errdefer std.sys.Fs.close_quiet(move fd)
    let st: std.sys.Stat = std.sys.Fs.stat_fd(fd)?
    if !(st.kind is std.sys.FileKind.File) {
        fail std.sys.io(std.sys.IoKind.Invalid, path)
    }
    fd
}
```

If `stat_fd` fails or the kind check fails, `errdefer` closes `fd` before the error returns. If both checks pass, the `errdefer` does not run, so the final `fd` transfers ownership to the caller. The caller then becomes responsible for closing it.

Temporary directories work the same way. `std.r#test.TempDir` is a linear handle created with `TempDir.new()`, `TempDir.with_prefix(prefix)`, or `TempDir.new_in(base, prefix)`. `TempDir.path(t)` returns the directory path, `TempDir.join(t, rel)` builds a safe child path, `TempDir.close(move t)?` removes the tree and reports failure, and `TempDir.close_quiet(move t)` removes it and drops any failure. `TempDir.keep(move t)` consumes the handle without removing the tree and returns the path.

```blood
test "remove a scratch directory on every structured exit" {
    provide { std.sys.SystemFs, std.sys.SystemEnv } {
        let dir: std.r#test.TempDir = std.r#test.TempDir.with_prefix("demo")?
        defer std.r#test.TempDir.close_quiet(move dir)
        let file: str = dir.join("a.txt")?
        std.sys.write_text(file, "hi")?
        assert std.sys.Fs.read_text(file)? == "hi"
    }
}
```

`TempDir.close_quiet` is a single direct call taking `move dir`, so the `defer` consumes the linear handle on every structured exit. `std.r#test.with_temp_dir(prefix) { path => ... }` wraps the same pattern for a scoped callback. Under `blood test`, the runner gives each native `HostEffectful` test a dedicated temporary root and removes it when the test ends, so leftovers from a failed `assert` or trap do not leak; a directory under a custom base outside that root is removed only on structured return or `fail`.

Cleanup can also remove a temp file on failure only. `errdefer { let _ = try std.sys.Fs.remove(tmp) }` runs only if the block fails, and discards the cleanup `Result` because `errdefer` cannot fail. Pair it with a normal publish or rename on success so the temporary file is either gone or promoted.

:::trap Traps skip cleanup
`defer` and `errdefer` run on structured exits, not on traps. A bounds violation, integer overflow, failed `assert`, or other trap ends the native process without unwinding. Keep cleanup relevant to failures, avoid traps in cleanup-sensitive code, and use the test runner's temporary root for test scratch space.
:::

## Reusing buffers and rolling back partial work

Keep allocations out of loops by reusing a buffer. `Bytes.clear()` resets the length to `0` and keeps the capacity; `Vec.clear()` and `Vec.truncate(0)` do the same for `Vec<T>`. `Bytes.truncate(len)` keeps a prefix, and `Vec.truncate(len)` does the same. Calls that read into a buffer, such as `Fs.read_into` and `Stdio.read_in`, append at the current length, so `clear()` is how you replace the contents instead of growing forever.

`errdefer` makes a partial append safe. Save the length before writing, register `errdefer out.truncate(base)`, and write the new bytes. If a later validation fails, the buffer rolls back to its earlier prefix while keeping its capacity; if the writes succeed, the `errdefer` does not run and the new bytes stay.

```blood
test "clear and truncate keep the allocation" {
    let out = std.bytes.Bytes.with_capacity(32)
    let cap0 = out.cap()
    let n: u64 = 3
    for i in 0..n {
        out.clear()
        out.push_str("item ")
        out.push_u64(i)
        assert out.to_str()?.starts_with("item ")
    }
    assert out.cap() == cap0

    out.clear()
    out.push_str("keep|")
    let base = out.len()
    out.push_str("partial")
    out.truncate(base)
    assert out.to_str()? == "keep|"
}
```

`std.text.clear` on an owned `str` demotes reachable tests from pure to host-effectful; prefer a fresh `let s = ""` for short strings or a reused `Bytes` buffer in hot paths. `Bytes.clear()` only resets the length and does not touch the allocator.

Avoid hidden copies when reusing buffers. `v.get(i)` and `m.get(k)` clone on a hit, while `v.get_view(i)`, `m.get_view(k)`, and `v[i]` borrow. `v.filter` clones kept elements into a new `Vec`, while `v.retain` filters in place. `Bytes.push_bytes(slice)` copies a whole run at once rather than pushing byte by byte. `Vec.remove(0)` shifts the rest of the vector on every call; use `std.VecDeque.pop_front` or a cursor instead. For whole-file reads that append, keep one `Bytes` and call `read_into` rather than creating a new buffer for each file.

## Budgets, overflow, and measuring allocations

`@budget(max_heap_allocs: N, max_steps: N, max_buffer_copies: N)` makes resource limits part of a function. In a `fn`, exceeding a budget traps with `heap_budget_exceeded`, `step_budget_exceeded`, or `buffer_copy_budget_exceeded` at the allocation or copy that broke it. In a `const`, the same violation is a compile error. Budgets stop inlining, so put `@budget(max_heap_allocs: 0)` on a private test wrapper or an outer loop, not on a hot inner-loop leaf that crosses units or copies owners.

```blood
@budget(max_heap_allocs: 0)
priv fn write_count(mut out: std.bytes.Bytes, n: u64) -> u64 {
    out.clear()
    out.push_u64(n)
    out.len()
}

test "a warmed buffer formats without allocating" {
    let out = std.bytes.Bytes.with_capacity(32)
    assert write_count(mut out, 123456) == 6
    assert out.to_str()? == "123456"
}
```

The initial `with_capacity(32)` runs outside the wrapper and supplies the storage. Inside the wrapper, `clear()` keeps that block and `push_u64` writes six digits into spare capacity, so `@budget(max_heap_allocs: 0)` holds. If the wrapper had to grow the buffer, the test would trap at the allocation with `heap_budget_exceeded`.

`@overflow(wrap)` is a per-function attribute for intentional wrapping. It makes `+`, `-`, `*`, and unary `-` wrap instead of trapping and masks shift counts, but only those behaviors change: `/ 0`, `MIN / -1`, and `MIN % -1` still trap, and bounds checks and UTF-8 checks are unaffected. `@overflow(trap)` is the default. Release builds keep overflow checks, so wrapping must be explicit.

```blood
@overflow(wrap)
priv fn add_wrapping(a: u64, b: u64) -> u64 { a + b }

@overflow(wrap)
priv fn shl_wrapping(x: u64, n: u64) -> u64 { x << n }

test "wrap only wraps arithmetic and shifts" {
    assert add_wrapping(std.u64.MAX, 1) == 0
    assert shl_wrapping(1, 64) == 1
}
```

`@overflow(wrap)` applies to the operations in that function's body; keep wrapping wrappers small and named so the intent is visible. For a single operation, `wrapping_add`, `wrapping_sub`, `wrapping_mul`, `checked_add`, and their siblings express the same choice at the call site without changing the function's defaults.

To measure instead of guessing, read the per-thread counters `std.perf.heap_allocs()`, `std.perf.heap_bytes()`, and `std.perf.buffer_copies()`. They are cumulative, monotonic counters that never decrement or reset; compare a delta across a window after warming up, and keep results alive with `x.black_box()` where needed:

```blood
test "counting commas does not allocate" {
    let before = std.perf.heap_allocs()
    let n = std.u64.black_box(std.bytes.count_byte(b"a,b,c", ','))
    assert n == 2
    assert std.perf.heap_allocs() == before
}
```

For whole-program evidence, `blood profile ENTRY --alloc` shows allocation sites and `--heap-live` shows what is still live at exit; `blood profile ENTRY --static` reports remaining traps and spills, and `blood bench` compares runs with `--save TAG` and `--compare TAG`. Use `blood profile --save` and `--compare` when changing allocation behavior so a regression is caught by numbers rather than intuition. `blood test` runs the budget traps as failures in the same way as any other test failure.

:::tip Cleanup order is reverse construction order
If you open two descriptors or create a directory and a file inside it, register each defer immediately after creating its resource. Reverse order then closes the file before removing the directory. Registering cleanups late, after fallible work, leaves an unwinding path with no cleanup at all.
:::

:::exercise Roll back a failed append
Write `append_tagged(mut out: std.bytes.Bytes, tag: str, body: str) fails { std.Malformed }` that records `base = out.len()`, appends `tag`, fails `std.Malformed { at: tag.len() }` when `body` is empty, and otherwise appends `:body`. Register `errdefer out.truncate(base)` after recording `base`, so a failed call leaves `out` as it started. Include a test for success, failure, and the unchanged length after failure.

:::answer
```blood
pub fn append_tagged(
    mut out: std.bytes.Bytes,
    tag: str,
    body: str,
) -> () fails { std.Malformed } {
    let base = out.len()
    errdefer out.truncate(base)
    out.push_str(tag)
    if body.len() == 0 { fail std.Malformed { at: tag.len() } }
    out.push_byte(':')
    out.push_str(body)
}

test "errdefer rolls back a partial append" {
    let out = std.bytes.Bytes.with_capacity(32)
    out.push_str("keep|")
    append_tagged(mut out, "tag", "body")?
    assert out.to_str()? == "keep|tag:body"

    let before = out.len()
    let failed: bool = try {
        append_tagged(mut out, "tag", "")?
        false
    } catch {
        std.Malformed { .. } => true,
    }
    assert failed
    assert out.len() == before
    assert out.to_str()? == "keep|tag:body"
}
```

The `errdefer` is registered before the first write, so the empty-body failure unwinds past `truncate(base)` and removes the partial `tag`. On success the `errdefer` is skipped and the colon and body remain. The length check and the final contents check both confirm the rollback, and the buffer keeps its capacity for the next append.
:::
:::

## What comes next

Next, see how cleanup and failures meet at the program boundary in [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html). For profiling commands, benchmarks, and more hidden-copy patterns, read [Performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html), and for test layers that remove real filesystem dependencies from cleanup tests, see [Deterministic tests with services and MemFs](deterministic-tests-services.html).
