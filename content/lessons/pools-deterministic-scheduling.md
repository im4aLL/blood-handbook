`std.tasks` provides `PoolTasks` (native work-stealing OS threads) and `Tasks.Deterministic` (seeded cooperative fibers in the BIR VM for reproducible tests).

## PoolTasks and bounded parallelism

```blood
let total = provide { std.tasks.PoolTasks } {
    scope(max_concurrency = 2) {
        let a = fork { lookup(1u64) }
        let b = fork { lookup(2u64) }
        let c = fork { lookup(3u64) }
        let d = fork { lookup(4u64) }
        a.join_ok() + b.join_ok() + c.join_ok() + d.join_ok() // 100
    }
}
```

| Call / Env | Meaning |
|---|---|
| `std.tasks.Tasks.width()` | Target runnable tokens (sized from CPUs; clamped by `carrier_limit()`) |
| `std.tasks.Tasks.carrier_limit()` | Max jobs holding a carrier thread at once, including blocked jobs |
| `BLOOD_THREADS` | Sets `width()` when decimal in `1..=4096`; invalid values fall back to CPU count |

- `PoolTasks` workers get 8 MiB stacks and help with queued scope jobs while waiting.
- On `wasm32`, `PoolTasks` runs inline with `width() == 1`.
- `PoolTasks` requires the `.Scheduler` cap (or `test_caps`); `Tasks.Deterministic` compiles with `caps: []`.

:::note PoolTasks is native by design
`blood test --engine vm` refuses tests that provide `PoolTasks` and fork real work. Keep VM scheduler tests on `Tasks.Deterministic`.
:::

## Parallel loops and combinators

```blood
let items: Vec<u64> = [1u64, 2u64, 3u64, 4u64]
let squared = provide { std.tasks.PoolTasks } {
    std.tasks.par_map(items.view_of(), |x: u64| -> u64 { x * x }) // [1, 4, 9, 16]
}
```

```blood
let out: Vec<u64> = provide { std.tasks.PoolTasks } {
    std.tasks.for_n_bounded<u64>(10u64, 3u64, |i: u64| -> u64 { i * 2u64 }) // [0, 2, ..., 18]
}
```

| Combinator | Behavior |
|---|---|
| `par_map(items, f) -> Vec<U>` | Preserves input order |
| `par_for(items, f)` | Visits every item even if canceled |
| `par_map_dynamic(items, chunk_len, f)` | Work-steals chunks for variable item costs |
| `par_for_chunks_mut(mut items, chunk_len, f)` | Disjoint mutable slices; `chunk_len == 0` traps; ignores cancel |
| `for_n_bounded(n, max_conc, f) -> Vec<T>` | Order-preserving `0..n`; fills all slots even if canceled |
| `for_n_unordered(n, max_conc, f)` | Dynamic indices; stops claiming when canceled |
| `all_n(n, max_conc, f) -> Result<Vec<T>, E>` | Ordered successes; first `Err` cancels siblings |
| `race_n_ok(n, max_conc, f) -> Result<T, E>` | First `Ok` wins; all fail returns lowest-index `Err` |
| `run_workers(workers, run_one) -> Vec<T>` | Runs `0..workers` in contiguous runs; index order |
| `parallel_for(workers, f)` | Side-effecting `run_workers` (`0` = noop, `1` = inline) |

- Closures capture only `Shareable` state (and `shareable` ambient services) and return `Portable` values. Returning owned `str` built on workers needs an ambient `Arena`.
- `for_n_bounded` / `for_n_unordered` cap workers at 64 and require `max_concurrency > 0`.
- In `run_workers` / `parallel_for`, do not wait on another worker index within a run.

:::tip Pick the cap from the work
Use `width()` (or a small multiple) for CPU-bound work and a modest cap for blocking work. Channels, mutexes, and most `std.sys` waits lend their token, while most `std.os` and C calls do not.
:::

## Deterministic scheduling and virtual time

`SimClock` couples `std.sys.Clock` to VM virtual time under `Tasks.Deterministic`:

```blood
provide { std.tasks.Tasks = std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
    let slept = scope {
        let t = fork {
            let start = std.sys.Clock.now()
            std.sys.Clock.sleep(std.time.seconds(3600))
            std.sys.Clock.now() - start
        }
        t.join_ok() // 3_600_000_000_000 under --engine vm; 0 natively
    }
}
```

`std.sys.Clock.Test` works with any scheduler including `PoolTasks` (`advance`, `sleep`, `set_step`, `reset`, `reading`):

```blood
provide { std.tasks.Tasks = std.tasks.PoolTasks, std.sys.Clock.Test } {
    std.sys.Clock.Test.advance(std.time.nanos(100u64))
    let now = scope {
        let t = fork {
            std.sys.Clock.sleep(std.time.nanos(25u64))
            std.sys.Clock.now()
        }
        t.join_ok() // 125
    }
}
```

Pin interleavings with `std.tasks.fiber_seed(seed)` and sweep with `blood test --engine vm --seeds 0:8` (see [deterministic services](deterministic-tests-services.html)):

```blood
test "the shorter sleep wins for every schedule seed" (seed: u64) {
    std.tasks.fiber_seed(seed)
    provide { std.tasks.Tasks.Deterministic } {
        let source = race { reply("primary", 40), reply("replica", 10) }
        assert source == "replica"
    }
}
```

:::trap Real services make a deterministic test native
`PoolTasks` forks, real files, real clocks, and network services make `--engine vm` refuse a test. Separate pure VM scheduler tests from native IO tests.
:::

## Waker and event-loop tests

`std.sys.Waker` (`Shareable + Portable`) wakes a `std.sys.Poller` across threads; repeated `wake()` calls coalesce into one event:

```blood
provide { std.sys.Poll.Test } {
    let p = std.sys.Poll.open()?
    let w = p.waker(std.sys.WAKE_TOKEN)?
    defer std.sys.Waker.release(move w)
    let out: Vec<std.sys.PollEvent> = Vec.with_capacity(4)
    w.wake()
    w.wake()
    let n = std.sys.Poll.wait(mut p, mut out, .Some(1_000_000_000))? // 1; w.signal_count() == 1
    std.sys.Poll.close(mut p)?
}
```

Use `Waker` only for poller event loops (`Channel`, `CancelSource`, or `WaitFlag` for general signaling). Never call `wake()` or `release()` while holding a mutex; lockdep flags `Waker.wake called while holding mutex`.

Add `@timeout(ms: 2000)` to concurrency tests as a safety net for lost wakeups.

:::exercise Bound the fan-out and pin the schedule

Write `square_sum(n: u64) -> u64 needs { std.tasks.Tasks }` using `for_n_bounded` with concurrency 4, test it under both `PoolTasks` and `Tasks.Deterministic`, and add a seeded test asserting two forked atomic increments always equal 2.

:::answer Show the implementation and tests

```blood title="src/bounded_tests.blood"
namespace demo

fn square_sum(n: u64) -> u64 needs { std.tasks.Tasks } {
    let parts: Vec<u64> = std.tasks.for_n_bounded<u64>(n, 4u64, |i: u64| -> u64 { i * i })
    let sum = 0u64
    for x in parts { sum = sum + x }
    sum
}

test "square_sum works on the pool and the deterministic scheduler" {
    let pool = provide { std.tasks.PoolTasks } { square_sum(10u64) }
    let det = provide { std.tasks.Tasks.Deterministic } { square_sum(10u64) }
    assert pool == 285u64 && det == 285u64
}

test "two atomic increments never lose a count" (seed: u64) {
    std.tasks.fiber_seed(seed)
    let hits = std.sync.Atomic.new<u64>(0u64)
    provide { std.tasks.Tasks.Deterministic } {
        scope {
            let a = fork { let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel) }
            let b = fork { let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel) }
            let _ = a.join()
            let _ = b.join()
            ()
        }
    }
    assert std.sync.Atomic.into_inner<u64>(move hits) == 2u64
}
```
:::
:::

## What comes next

Explore the [standard library tour](std-tour.html), or see the [command-line capstone](capstone-cli.html) and [JSON API capstone](capstone-json-api.html).
