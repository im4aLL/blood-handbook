`defer` runs cleanup on every structured exit, and `errdefer` runs only when a scope fails. Pair them with linear handles for guaranteed release, and use `@budget` and `@overflow(wrap)` to enforce resource and arithmetic rules.

## Defer and errdefer

```blood
priv fn deferred_log(mut log: Vec<u64>, should_fail: bool) fails { std.NotFound } {
    defer log.push(1)
    defer log.push(2)
    errdefer log.push(3)
    if should_fail { fail std.NotFound {} }
}
// success: log == [2, 1]        (LIFO; errdefer skipped)
// failure: log == [3, 2, 1]     (errdefer first, then defers LIFO)
```

- `defer` runs on fallthrough, `return`, `?`, `fail`, `break`, and `continue` in reverse registration order (LIFO).
- `errdefer` runs only on failure (`fail` or `?`). It cannot fail; handle cleanup errors locally (`let _ = try cleanup()`).
- A `return` or `?` jumping out of a `defer` body is `jump_out_of_defer`.
- If a deferred action fails on normal exit, its failure propagates; during unwinding, the original failure wins.
- Returning a linear value through fallible cleanup is `linear_not_consumed`.

## Linear resources and ownership transfer

```blood
pub fn write_line(path: str, line: str) -> ()
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?
    defer std.sys.Fs.close_quiet(move fd)   // register right after open
    std.sys.Fs.write_all(fd, line)?
}
```

Use `errdefer` to close on failure while returning ownership on success:

```blood
pub fn open_checked(path: str) -> std.os.Fd
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Read)?
    errdefer std.sys.Fs.close_quiet(move fd)
    let st = std.sys.Fs.stat_fd(fd)?
    if !(st.kind is std.sys.FileKind.File) { fail std.sys.io(std.sys.IoKind.Invalid, path) }
    fd                                     // errdefer skipped; caller owns fd
}
```

Temporary directories follow the same linear pattern:

```blood
provide { std.sys.SystemFs, std.sys.SystemEnv } {
    let dir = std.r#test.TempDir.with_prefix("demo")?
    defer std.r#test.TempDir.close_quiet(move dir)
    let file = dir.join("a.txt")?
    std.sys.write_text(file, "hi")?        // read back as "hi"
}
```

- `Fs.close(move fd)?` reports close errors; `close_quiet` drops them so cleanup does not mask an existing error.
- `TempDir` also supports `new()`, `new_in(base, prefix)`, `path(t)`, `close(move t)?`, `keep(move t)`, and `with_temp_dir(prefix) { path => ... }`.
- `blood test` gives native `HostEffectful` tests a temporary root removed after the test (custom `new_in` bases outside it rely on `defer`).

:::trap Traps skip cleanup
Failed `assert`, bounds violations, and integer overflows trap and exit without running `defer` or `errdefer`.
:::

## Reusing buffers and rolling back partial work

```blood
let out = std.bytes.Bytes.with_capacity(32)
let cap0 = out.cap()
for i in 0..3 {
    out.clear()                            // length = 0, capacity unchanged
    out.push_str("item ")
    out.push_u64(i)
}
// out.cap() == cap0

out.clear()
out.push_str("keep|")
let base = out.len()
errdefer out.truncate(base)                // rolls back partial append on failure
out.push_str("partial")
```

- `Bytes.clear()`, `Vec.clear()`, and `Vec.truncate(len)` keep capacity. `Fs.read_into` and `Stdio.read_in` append at current length.
- Avoid hidden copies: prefer `get_view(i)` / `v[i]` over `get(i)`, `retain` over `filter`, `Bytes.push_bytes(slice)` over byte-by-byte pushes, and `std.VecDeque.pop_front` over `Vec.remove(0)`.
- `std.text.clear` on `str` demotes reachable tests to host-effectful; prefer `let s = ""` or a reused `Bytes`.

## Budgets, overflow, and counters

```blood
@budget(max_heap_allocs: 0)
priv fn write_count(mut out: std.bytes.Bytes, n: u64) -> u64 {
    out.clear()
    out.push_u64(n)
    out.len()
}

let out = std.bytes.Bytes.with_capacity(32)
let len = write_count(mut out, 123456)     // 6; 0 allocations
```

- `@budget(max_heap_allocs: N, max_steps: N, max_buffer_copies: N)` traps in `fn` (`heap_budget_exceeded`, `step_budget_exceeded`, `buffer_copy_budget_exceeded`) and errors at compile time in `const`. It stops inlining, so place it on outer wrappers.

```blood
@overflow(wrap)
priv fn add_wrapping(a: u64, b: u64) -> u64 { a + b }    // MAX + 1 == 0

@overflow(wrap)
priv fn shl_wrapping(x: u64, n: u64) -> u64 { x << n }   // 1 << 64 == 1
```

- `@overflow(wrap)` wraps `+`, `-`, `*`, unary `-`, and masks shifts (`/ 0`, `MIN / -1`, `MIN % -1`, bounds, and UTF-8 checks still trap). `@overflow(trap)` is the default even in release.
- Single-call alternatives: `wrapping_add`, `wrapping_sub`, `wrapping_mul`, `checked_add`.

```blood
let before = std.perf.heap_allocs()
let n = std.u64.black_box(std.bytes.count_byte(b"a,b,c", ','))  // 2
// std.perf.heap_allocs() == before
```

- Monotonic per-thread counters: `std.perf.heap_allocs()`, `heap_bytes()`, `buffer_copies()`.
- CLI tools: `blood profile ENTRY --alloc`, `--heap-live`, `--static`, and `blood bench --save TAG` / `--compare TAG`.

:::tip Cleanup order is reverse construction order
Register each `defer` right after creating its resource so a file closes before its parent directory is removed.
:::

:::exercise Roll back a failed append
Write `append_tagged(mut out: std.bytes.Bytes, tag: str, body: str) -> () fails { std.Malformed }` that saves `base = out.len()`, registers `errdefer out.truncate(base)`, appends `tag`, fails `std.Malformed { at: tag.len() }` if `body` is empty, and otherwise appends `:body`. Test success, failure, and unchanged length after failure.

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
    } catch { std.Malformed { .. } => true }
    assert failed
    assert out.len() == before
    assert out.to_str()? == "keep|tag:body"
}
```

Registering `errdefer` before the first write guarantees the empty-body failure truncates back to `base` while preserving capacity.
:::
:::

## What comes next

Next: [Main, arguments, environment, and exit codes](main-args-env-exit-codes.html), [Performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html), and [Deterministic tests with services and MemFs](deterministic-tests-services.html).
