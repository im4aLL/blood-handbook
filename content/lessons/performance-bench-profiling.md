Measure before optimizing: use `blood profile` to locate hotspots and allocations, `blood bench` for microbenchmarks, `@budget` to guard hot paths, and `std.simd` for vectorized loops.

## Profile and compare runs

| Question | Command |
|---|---|
| Where does time go? | `blood profile ENTRY --lines` or `--callers SUBSTR` |
| What asm was emitted? | `blood profile ENTRY --fn SUBSTR --asm` |
| Allocations / live heap at exit? | `blood profile ENTRY --alloc` or `--heap-live` |
| Remaining traps/spills/checks? | `blood profile ENTRY --static` / `--prove` |
| PGO execution counts? | `blood profile --profdata PATH` |
| Did it regress? | `--save TAG`, then `--compare TAG` (exits 2 on rise) |
| Compare two programs? | `blood profile ENTRY --against CMD --runs 6` (even, >= 6) |

- Pass `--no-checksum` if stdout intentionally varies across runs.
- Record `blood --version`, CPU, flags, and input. Compare rivals with matching overflow checks (e.g. `rustc -O -C overflow-checks=yes`).
- Build/tuning knobs: `--opt 3`, `--lto thin` (Linux needs `ld.lld`), `--pgo generate` / `--pgo use=merged.profdata` (`llvm-profdata` / `BLOOD_LLVM_BIN`), `BLOOD_CPU` (`x86-64-v3`, `apple-m1`, `generic`, `native`), `BLOOD_THREADS` (`1..=4096`), `BLOOD_JOBS`, `BLOOD_OBJ_CACHE=0`.

:::trap Numbers need context
Blood is pre-alpha; tie every benchmark claim to its compiler version, target, flags, and input.
:::

## Write benchmarks with blood bench

```blood
@overflow(wrap)
priv fn fold_bytes(h0: u64, data: [u8]) -> u64 {
    let h: u64 = h0
    for i in 0..data.len() {
        h = (h ^ data[i].to_u64()) * 0x100000001b3u64
    }
    h
}

pub fn bench_fold_bytes(mut b: std.perf.Bencher) -> u64 {
    let text = std.text.repeat("the quick brown fox jumps over the lazy dog\n", 4096)
    let data: [u8] = text
    b.set_bytes_per_iter(data.len()) // reports SI throughput
    let h: u64 = 0xcbf29ce484222325u64
    while b.step() { h = fold_bytes(h, data) } // setup above b.step() is untimed
    h
}
```

- `bench_*` functions must be `pub fn(mut b: std.perf.Bencher) -> u64` with no `needs`, `fails`, `requires`, or type params (having `needs` exits 1 with `unsupported_service_needs`).
- `@overflow(wrap)` wraps `+`, `-`, `*`, unary `-`, and masks shifts; `/ 0`, `MIN / -1`, and `MIN % -1` still trap.
- Default `BenchConfig`: 5 ms/batch, 3 warmups, 15 samples. Flags: `-k SUBSTR`, `--samples N`, `--warmup-ms`, `--min-ms`, `--hw`, `--save TAG`, `--compare REF`.

## Counters and @budget

```blood
let allocs_before = std.perf.heap_allocs()
let start = std.perf.now_ns()
let count: u64 = 0
for _ in 0..iters { count = count.wrapping_add(std.bytes.count_byte(data, '\n')) }
let elapsed = std.perf.now_ns().saturating_sub(start)
let allocs = std.perf.heap_allocs().saturating_sub(allocs_before)
(std.u64.black_box(elapsed), std.u64.black_box(count) ^ allocs)
```

- `std.perf` counters are cumulative per-thread: `now_ns()` (returns `0` on Wasm), `heap_allocs()`, `heap_bytes()`, `buffer_copies()`, `steps()` (`0` natively).
- `@budget(max_heap_allocs: N, max_steps: N, max_buffer_copies: N)` traps with `heap_budget_exceeded`, `step_budget_exceeded`, or `buffer_copy_budget_exceeded` in `fn` (compile error in `const`). Put it on a private wrapper to avoid blocking inlining. See [cleanup, defer, errdefer, and budgets](cleanup-defer-errdefer-budgets.html).

```blood
@budget(max_heap_allocs: 0)
priv fn linear_sum(data: [u8]) -> u64 {
    let total: u64 = 0
    for b in data { total = total.wrapping_add(b.to_u64()) }
    total // 10 for [1, 2, 3, 4]
}
```

## Avoid hidden clones and reuse buffers

| Operation | Borrowing / in-place | Copying |
|---|---|---|
| `Vec<T>` element | `v[i]` or `v.get_view(i)` | `v.get(i)?` (clones, fails `NotFound`) |
| Filtering `Vec` | `v.retain { x => keep(x) }` | `v.filter { x => keep(x) }` |
| JSON field read | `std.json.Cursor` | `std.json.Value.get` |
| Byte buffer read | `std.buf.get` (traps `bounds_check`) | Copying slice helpers |
| Replacing contents | `clear()` / `truncate(0)` (keeps cap) | New `Vec` / `Bytes` |
| Queue pop front | `VecDeque.pop_front` / `for x in move v` | `Vec.remove(0)` loop |
| `Map` byte keys | `m.index_of_slice(data[a..b])?` | Copying slice per lookup |

- Use `std.SecureMap` for untrusted keys (`Map`/`Set`/`OrderedMap` are unseeded); `BTreeMap` for fixed-key tests.
- Reuse buffers with `with_capacity`, `reserve`, `Fs.read_into`, `Stdio.read_in`, `Bytes.push_bytes`, `Bytes.write_spare` (call `clear()` to replace rather than append).
- Bind `let b: [u8] = s` once outside tight byte loops.

## SIMD, inlining, and kernel limits

```blood
pub fn count_newlines(data: [u8]) -> u64 {
    let n = data.len()
    let at: u64 = 0
    let count: u64 = 0
    if n >= 32 {
        let limit = n - 32
        while at <= limit {
            let v: simd<u8, 32> = std.simd.u8x32.load_slice(data, at)
            count += (v == '\n').bitmask().popcount().to_u64()
            at += 32
        }
    }
    while at < n {
        if data[at] == '\n' { count += 1 }
        at += 1
    }
    count
}
```

- `load_slice` traps `bounds_check` if `at + 32 > data.len()`; use a scalar tail or `load_tail(data, at, pad)`.
- Prefer `u8x32` + `bitmask()` over `u8x64` on x86-64-v3. Avoid `pdep`/`pext` without runtime checks (slow on Zen 1/2).
- Attributes: `@inline`, `@inline(always)`, `@inline(never)`, `@cold`, `@align(128)` / `std.sync.CachePadded<T>` for contended atomics, `@derive(std.SoA)` for columnar scans.
- I/O notes: `Poll` uses `epoll`/`kqueue`/`WSAPoll` (fall back when `Uring.open` returns `.None`); `Net.connect_start` is non-blocking; `SyncMode.Stable` is durable (`.Ordered` on macOS only orders); use `mmap_shm_ro_fd` if another process writes; check optional kernel features via `std.sys.caps_snapshot()` (needs `std.sys.Caps`).

:::exercise Count a byte with SIMD and a scalar tail
Write `count_needle(data: [u8], needle: u8) -> u64` using `std.simd.u8x32.load_slice`, `splat`, `bitmask()`, and `popcount()` with a scalar tail loop, and test both paths.

:::answer
```blood
pub fn count_needle(data: [u8], needle: u8) -> u64 {
    let n = data.len()
    let at: u64 = 0
    let count: u64 = 0
    if n >= 32 {
        let limit = n - 32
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
    let text = std.text.repeat("ab,a,", 23) // 115 bytes: 3 blocks + 19 tail bytes
    assert count_needle(text, ',') == 46
    assert count_needle(b"no commas", ',') == 0
}
```
`load_slice` traps `bounds_check` if `at + 32 > data.len()`; use `load_tail` when a padded final read is acceptable.
:::
:::

## What comes next

Continue with [FFI, C ABI, and libraries](ffi-c-abi-libraries.html), [Clones and the clone ladder](clones-clone-ladder.html), or [Capstone: Build a command-line app](capstone-cli.html).
