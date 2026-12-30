Performance work starts with measurement. Blood gives you a profiling command, a statistical benchmark runner that discovers `bench_*` functions, per-thread allocation counters, compile-time budgets for hot paths, and portable SIMD types. You can find where time actually goes before changing code, and then prove the change with numbers instead of intuition.

This lesson covers the measurement loop on Blood 0.0.27: `blood profile`, `blood bench`, the `std.perf` counters, `@budget(max_heap_allocs: 0)`, `@overflow(wrap)`, hidden clones and buffer reuse, `std.simd.u8x32`, and the performance notes that matter when files and sockets enter the picture. Because Blood is pre-alpha, it also covers how to record measurements so they stay meaningful across compiler versions.

## Measure first, and record the conditions

The guide's rule is simple: use the same machine, change one thing, and interleave old and new runs. A benchmark that moves to another CPU or a different compiler version is not a comparison. Before you optimize, capture a baseline and check that the code you are timing actually runs.

`blood profile` is the diagnostic command. It builds the entry, runs it, and can answer different questions depending on the mode:

| Question | Command |
|---|---|
| Where does my program spend its time? | `blood profile ENTRY --lines` or `--callers SUBSTR` |
| What does a function compile to? | `blood profile ENTRY --fn SUBSTR --asm` |
| What allocates, and what is still live at exit? | `blood profile ENTRY --alloc` or `--heap-live` |
| Which traps and spills remain? | `blood profile ENTRY --static`; `--prove` counts checks before LLVM |
| Which runs dominate a PGO profile? | `blood profile --profdata PATH` (counts, not time) |
| Did it get slower? | `--save TAG`, then `--compare TAG`: exits 2 if instructions, allocations, or copies rise |
| Which of two programs is faster? | `blood profile ENTRY --against CMD --runs 6` (an even `--runs` of 6 or more) |

`blood profile` checks stdout across runs, rivals, and baselines. If the program's stdout varies by design, pass `--no-checksum` rather than letting the harness fail on a checksum mismatch. `blood bench` handles microbenchmarks instead: it discovers public `bench_*` functions and reports their timings.

Record four things with every measurement: the exact Blood version (`blood --version`), the machine and CPU, the build flags, and the benchmark input. `BLOOD_CPU` changes code generation: the default is `x86-64-v3` on x86-64 (AVX2) and `apple-m1` on Apple silicon, `generic` builds without optional CPU features, and `native` targets the machine you are on. Use `BLOOD_CPU=native` for local tuning, then confirm the result with the default or `generic` if portability matters. Release builds keep overflow checks, so a rival compiled without checked arithmetic is not an equal comparison; the guide suggests `rustc -O -C overflow-checks=yes` for a Rust rival.

Try tuning passes only after a profile points at a real cost. `blood build` supports `--opt 3`, `--lto thin` (Linux targets need `ld.lld`), and `--pgo generate` followed by merging `.profraw` with a matching host `llvm-profdata` and `--pgo use=merged.profdata`. `llvm-profdata` is not shipped with Blood; on Apple Clang use `xcrun llvm-profdata`, and point `BLOOD_LLVM_BIN` at the LLVM tools for `profile --profdata`. Re-profile after each change. `BLOOD_THREADS` (1 to 4096; 0, invalid, or larger values fall back to CPU count) sets `PoolTasks` width up to `Tasks.carrier_limit()`, `BLOOD_JOBS` sets compiler workers, and `BLOOD_OBJ_CACHE=0` turns off the object cache when you need a clean build.

:::trap Numbers need context
Blood is early pre-alpha with no backward compatibility before 1.0, so benchmark numbers are tied to a compiler snapshot and a machine. The repository's WebAssembly size table was measured with Blood 0.0.18 and Rust 1.100.1 and its README deliberately leaves speed numbers out until they are measured again. Re-run benchmarks on your commit and compiler version before quoting them, and do not treat a number from an older release note as a property of 0.0.27.
:::

## Write benchmarks that measure the right work

`blood bench` runs every public `bench_*` function with the shape `mut b: std.perf.Bencher -> u64`. A benchmark cannot declare `needs`, `fails`, `requires`, or type parameters. Any matched benchmark with `needs` makes the command exit 1 with `unsupported_service_needs` in `--json` mode before any benchmark runs. That keeps benchmarks service-free and reproducible.

Use the `Bencher` cursor correctly: code before the first `b.step()` call is untimed setup, and the loop body is the timed work. Return a checksum so the optimizer cannot remove the work, and derive each iteration from the previous checksum when possible.

```blood title="src/bench.blood"
namespace bench

@overflow(wrap)
priv fn fold_bytes(h0: u64, data: [u8]) -> u64 {
    let h: u64 = h0
    for i in 0..data.len() {
        h = (h ^ data[i].to_u64()) * 0x100000001b3u64
    }
    h
}

pub fn bench_fold_bytes(mut b: std.perf.Bencher) -> u64 {
    let text: str = std.text.repeat("the quick brown fox jumps over the lazy dog\n", 4096)
    let data: [u8] = text
    b.set_bytes_per_iter(data.len())
    let h: u64 = 0xcbf29ce484222325u64
    while b.step() {
        h = fold_bytes(h, data)
    }
    h
}

test "fold_bytes chains in order" {
    let start: u64 = 0xcbf29ce484222325u64
    let first: u64 = fold_bytes(start, b"a")
    assert first != start
    assert fold_bytes(first, b"b") == fold_bytes(start, b"ab")
}
```

`set_bytes_per_iter` lets the report show SI throughput (`1 MB = 1,000,000 bytes`) next to the timings. The fixture is built once before the loop, and `fold_bytes` consumes the previous checksum, so each iteration has a data dependency on the last one. `@overflow(wrap)` belongs on the fold helper because the multiply intentionally wraps; under the default trap mode the checked `*` would trap as soon as the checksum grows past `u64.MAX`. With `@overflow(wrap)`, `+`, `-`, `*`, and unary `-` wrap and shift counts are masked, while `/ 0`, `MIN / -1`, and `MIN % -1` still trap. Keep wrapping helpers small and named, or use `wrapping_add` and friends at a single call site.

`Bencher` calibrates an iteration count to a target batch duration, runs warmup batches, then records timed samples. The default `std.perf.BenchConfig` targets 5 ms per batch with 3 warmup batches and 15 timed samples; you can raise `--samples N` or pass `--warmup-ms` and `--min-ms` on the command line. Use `blood bench -k SUBSTR` to run one benchmark by name, `--hw` to collect hardware counters where the OS allows them, and `--save TAG` / `--compare REF` to store a baseline and judge a later run. Both `--save` and `--compare` switch hardware counters on for the judged run.

Make the benchmark look like the real workload. A tight loop over one byte measures the loop, not the function you care about. Use a fixture that matches production size and shape, include the allocation or parsing behavior that matters, and keep setup out of the timed body unless setup cost is the thing you are measuring. For comparing programs rather than functions, use `blood profile ENTRY --against CMD --runs 6` with an even run count of at least 6; the harness pairs runs so drift affects both sides equally.

## Profile the program and count allocations

Use `blood profile` when `blood bench` is too narrow or the schedule is unknown. `--lines` shows where sampled time lands, and `--callers SUBSTR` answers who calls a function. `--alloc` lists allocation sites, while `--heap-live` reports what is still live at exit. `--static` reports traps and spills left after optimization, and `--prove` counts checks before LLVM sees them, which tells you whether a missing proof came from the source or from optimization. `--profdata PATH` reads a PGO profile and counts executions rather than timing them. `--asm` with `--fn SUBSTR` shows what one function compiles to.

Inside the program, `std.perf` exposes cumulative per-thread counters. `std.perf.now_ns()` is a monotonic clock in nanoseconds since boot (`CLOCK_UPTIME_RAW` on macOS, `CLOCK_MONOTONIC` on Linux, `QueryPerformanceCounter` on Windows) and needs no `Clock` capability. `std.perf.heap_allocs()`, `std.perf.heap_bytes()`, and `std.perf.buffer_copies()` count this thread's allocations, allocated bytes, and buffer copies. `std.perf.steps()` reports VM steps and returns `0` in native binaries. Keep computed values alive with `x.black_box()` so the optimizer does not delete the thing you are measuring.

```blood title="src/timing.blood"
namespace timing

pub fn measure_count(data: [u8], iters: u64) -> (u64, u64) {
    let allocs_before: u64 = std.perf.heap_allocs()
    let start: u64 = std.perf.now_ns()
    let count: u64 = 0
    for _ in 0..iters {
        count = count.wrapping_add(std.bytes.count_byte(data, '\n'))
    }
    let elapsed: u64 = std.perf.now_ns().saturating_sub(start)
    let allocs: u64 = std.perf.heap_allocs().saturating_sub(allocs_before)
    (std.u64.black_box(elapsed), std.u64.black_box(count) ^ allocs)
}
```

On Wasm, `std.perf.now_ns()` always returns `0` so the runtime links without a clock; use `std.sys.Clock.Live` on WASI or a custom clock layer on `wasm32-unknown-unknown`, and take wasm timings from JavaScript. The counters are cumulative and never reset, so compare deltas across a window after warming up.

`@budget(max_heap_allocs: N, max_steps: N, max_buffer_copies: N)` turns an allocation limit into a checked property. In a `fn`, exceeding a budget traps with `heap_budget_exceeded`, `step_budget_exceeded`, or `buffer_copy_budget_exceeded` at the allocation or copy that broke it. In a `const`, the same violation is a compile error. Budgets can block inlining, so put the budget on a small private wrapper around the code you are checking rather than on a hot leaf.

```blood title="src/budget_tests.blood"
namespace budget

@budget(max_heap_allocs: 0)
priv fn linear_sum(data: [u8]) -> u64 {
    let total: u64 = 0
    for b in data {
        total = total.wrapping_add(b.to_u64())
    }
    total
}

test "linear_sum stays allocation-free" {
    let data: [u8; 4] = [1, 2, 3, 4]
    assert linear_sum(data) == 10
}

test "formatting into a warmed buffer does not allocate" {
    let out = std.bytes.Bytes.with_capacity(32)
    out.push_str("warm")
    let before: u64 = std.perf.heap_allocs()
    out.clear()
    out.push_u64(42)
    let n: u32 = std.u32.black_box(out.len().to_u32())
    assert n == 2
    assert std.perf.heap_allocs() == before
    assert out.to_str()? == "42"
}
```

`linear_sum` does no heap work, so `@budget(max_heap_allocs: 0)` passes and returns 10; if a future edit adds a `Vec` or a formatting helper, the test traps at the offending allocation instead of quietly getting slower. The second test warms a `Bytes` buffer, measures `heap_allocs()`, clears and refills it inside capacity, and checks the counter is unchanged. Note that `to_str()` is called after the counter check because converting a buffer to an owned `str` may allocate. For the full budget and cleanup semantics, including `@budget` on `Bytes` reuse with `errdefer`, see [Cleanup: defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html).

## Avoid hidden clones and reuse buffers

Blood makes cloning explicit, but some standard methods clone on a hit while others borrow. The hidden copy is easy to miss because both spellings look ordinary. Pick the borrowing method when you only read:

| Operation | Borrowing or in-place form | Copying form |
|---|---|---|
| Element of `Vec<T>` | `v[i]` or `v.get_view(i)` (`Option<view T>`) | `v.get(i)?` clones and fails `NotFound` |
| Filtering a `Vec` | `v.retain { x => keep(x) }` filters in place | `v.filter { x => keep(x) }` clones kept elements |
| Reading a JSON object field | `std.json.Cursor` field walking | `std.json.Value.get` clones on a hit |
| Reading a byte buffer | `std.buf.get` borrows and traps `bounds_check` | copying slice helpers |
| Replacing buffer contents | `v.clear()` or `v.truncate(0)` keeps capacity | constructing a new `Vec` or `Bytes` |
| Removing the front of a queue | `std.VecDeque.pop_front`, a cursor, or `for x in move v` | `Vec.remove(0)` in a loop shifts the rest every time |
| Byte keys in a `Map` | `Map<Vec<u8>, V>` plus `m.index_of_slice(data[a..b])?` | copying each key slice |

`std.Map`, `std.Set`, and `std.OrderedMap` use an unseeded hash, so they are fast and deterministic but not safe against chosen colliding keys. For untrusted keys, use `std.SecureMap<Vec<u8>, V>` (or `std.SecureMap<K, ()>` for a set); for fixed-key tests and compile-time data, `std.BTreeMap` is the alternative.

Reuse storage instead of allocating per item. `Vec.with_capacity<T>(n)` and `Bytes.with_capacity(n)` preallocate; `clear()` and `truncate(0)` reset length without releasing capacity; `reserve(spare)` grows once. `std.sys.Fs.read_into(path, mut data)` appends a file's bytes to an existing `Bytes`, so a loop over many files can keep one buffer and clear it between files. `Stdio.read_in(mut buf)` and `Bytes.read_from_fd` (which needs `std.os.Libc`) also append at the current length, so call `clear()` when you want to replace rather than accumulate. `Bytes` is the hot output buffer: use `push_bytes(d[a..b])` to copy a whole run instead of pushing bytes one at a time, and `write_spare` to append into spare capacity without zero-filling it first.

Two smaller habits remove repeated work. If you call `s.byte(i)` many times on an owned `str`, bind `let b: [u8] = s` once so each access reads the bytes directly. If a loop searches for items in a large collection, build a `Map` or `Set` once instead of scanning, and sort once at the end rather than sorting on every insert.

## SIMD, inlining, and system calls

`std.simd` provides `simd<T, N>` types and companion namespaces such as `std.simd.u8x32`. A vector is stored exactly as its `[T; N]`, so `from_array` and `to_array` cost nothing. Comparisons produce `simd<bool, N>` masks with `bitmask()`, `any()`, `all()`, and `select()`; `bitmask()` is often the fastest way to turn a per-lane test into a count. This function counts newlines 32 bytes at a time and handles the tail scalar:

```blood title="src/simd_count.blood"
namespace simd_count

pub fn count_newlines(data: [u8]) -> u64 {
    let n: u64 = data.len()
    let at: u64 = 0
    let count: u64 = 0
    let nl: u8 = '\n'
    if n >= 32 {
        let limit: u64 = n - 32
        while at <= limit {
            let v: simd<u8, 32> = std.simd.u8x32.load_slice(data, at)
            count += (v == nl).bitmask().popcount().to_u64()
            at += 32
        }
    }
    while at < n {
        if data[at] == nl { count += 1 }
        at += 1
    }
    count
}

test "SIMD newline count matches the scalar tail" {
    let text: str = std.text.repeat("ab\n", 40)
    let data: [u8] = text
    assert count_newlines(data) == 40
    assert count_newlines("no newline") == 0
    assert count_newlines("a\nb\nc\n") == 3
}
```

`load_slice` reads 32 elements from a `[u8]` slice and traps `bounds_check` unless `at + 32 <= data.len()`, so the loop stops at `n - 32` and the scalar loop finishes the remaining bytes. `store_slice` writes vector lanes back into a mutable slice, and `load_tail(data, at, pad)` loads at most 32 bytes and pads past the end with `pad` so a tail never reads outside the slice. On x86-64-v3, two `u8x32` operations with `boolx32.bitmask()` are usually a better fit than `u8x64`; do not use `pdep` or `pext` without a runtime check because they are slow on AMD Zen 1 and Zen 2. On WebAssembly, SIMD128 is enabled by default; set `BLOOD_CPU=-mno-simd128` to turn it off.

Use inlining attributes deliberately. `@inline` is a hint, `@inline(always)` forces inlining, and `@inline(never)` keeps a hot helper out of line. Split a tiny `@inline` fast path from a `@cold` slow path instead of putting both attributes on one function. In parallel code, pad atomics written by different threads with `@align(128)` or `std.sync.CachePadded<T>` to avoid false sharing, and prefer `std.tasks.par_for_chunks_mut` or `par_map_dynamic` over hand-spawning tasks. `@derive(Eq, Ord)` compares enum tags first, and `@derive(std.SoA)` stores each field in its own `Vec`, which is useful when one field is scanned far more than the rest of the record.

### Files, sockets, and kernel limits

For I/O-heavy code, choose the mechanism that matches the kernel and the access pattern:

- `std.sys.Poll` uses `epoll` on Linux, `kqueue` on macOS, and `WSAPoll` on Windows. On Linux, `std.sys.Uring.open` returns `.None` when `io_uring` is blocked; fall back to `Poll` instead of retrying blindly.
- `std.sys.Net.connect_start` starts a connection without blocking, so a client can keep other work moving while the handshake completes.
- `std.os.SyncMode.Stable` requests the strongest flush the system offers. `.Ordered` is faster on macOS and Linux, but on macOS it only keeps writes in order, not durable.
- `std.sys.Fs.mmap_ro_os` and `mmap_ro_fd` are for files that nobody else writes. If another process may change the memory, use `mmap_shm_ro_fd` so the mapping reflects the shared-memory rules.
- `std.sys.caps_snapshot()` reports which optional kernel features really work. It needs `std.sys.Caps`, which is not part of `Host`; do not infer support from version numbers or OS names.

:::exercise Count a byte with SIMD and a scalar tail
Write `count_needle(data: [u8], needle: u8) -> u64` using `std.simd.u8x32.load_slice`, `splat`, `bitmask()`, and `popcount()`, with a scalar loop for the tail. Add a test that exercises both the vector body and the tail. Then explain why `load_slice` cannot replace the tail loop when `data.len()` is not a multiple of 32.

:::answer
```blood
pub fn count_needle(data: [u8], needle: u8) -> u64 {
    let n: u64 = data.len()
    let at: u64 = 0
    let count: u64 = 0
    if n >= 32 {
        let limit: u64 = n - 32
        let want = std.simd.u8x32.splat(needle)
        while at <= limit {
            let v = std.simd.u8x32.load_slice(data, at)
            count += (v == want).bitmask().popcount().to_u64()
            at += 32
        }
    }
    while at < n {
        if data[at] == needle { count += 1 }
        at += 1
    }
    count
}

test "vector blocks and the tail agree" {
    let text: str = std.text.repeat("ab,a,", 23)
    let data: [u8] = text
    assert count_needle(data, ',') == 46
    assert count_needle(b"no commas", ',') == 0
}
```

`23 * 5` is 115 bytes, which runs three 32-byte vector blocks and then 19 scalar bytes, so both paths run. The scalar tail is required because `load_slice` traps `bounds_check` whenever `at + 32 <= data.len()` is false; it is not a padded load. When a padded final read is acceptable, `std.simd.u8x32.load_tail` avoids the scalar loop by reading at most 32 bytes and filling the rest with `pad`.
:::
:::

## What comes next

Next, see how performance choices meet the language boundary in [FFI, C ABI, and libraries](ffi-c-abi-libraries.html). For more on the clone ladder and buffer ownership that drive many hidden copies, read [Clones and the clone ladder](clones-clone-ladder.html), and for a complete build that puts these tools to work, follow [Capstone: Build a command-line app](capstone-cli.html).
