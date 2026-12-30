`std.tasks` gives you two schedulers with very different jobs. `PoolTasks` runs tasks on a native work-stealing pool of OS threads so CPU-bound and IO-bound work can use multiple cores. `Tasks.Deterministic` runs tasks as seeded cooperative fibers in the BIR VM so tests can replay the same interleaving. This lesson shows how to bound parallelism with scopes and bounded loops, how to move parallel work onto a pool, and how to make concurrency tests reproducible with `SimClock`, `Clock.Test`, seeds, and `Poll.Test` with deterministic waker delivery.

## PoolTasks and bounded parallelism

Task code declares `needs { std.tasks.Tasks }`; the caller chooses the layer. Programs and native tests provide `std.tasks.PoolTasks`:

```blood title="src/lookup_tests.blood"
namespace demo

fn lookup(n: u64) -> u64 needs { std.tasks.Tasks } { n * 10u64 }

test "four lookups run two at a time" {
    provide { std.tasks.PoolTasks } {
        let total = scope(max_concurrency = 2) {
            let a = fork { lookup(1u64) }
            let b = fork { lookup(2u64) }
            let c = fork { lookup(3u64) }
            let d = fork { lookup(4u64) }
            let (x, y, z, w) = (a.join_ok(), b.join_ok(), c.join_ok(), d.join_ok())
            x + y + z + w
        }
        assert total == 100u64
    }
}
```

`scope(max_concurrency = N)` bounds the number of concurrent forks from this scope's owner; `N` must be an integer literal. Waiting forks may run queued work, so the bound is not an idle reservation. `PoolTasks` runs each fork as a job on the process work-stealing pool, and every join and scope exit waits while helping with that scope's queued jobs. The calling thread can run a job too, and `PoolTasks` workers get 8 MiB stacks, so do not create deep native stack frames inside parallel callbacks.

Two queries describe this pool:

| Call | Meaning |
|---|---|
| `std.tasks.Tasks.width()` | Target count of runnable tokens, sized from the CPUs available to the process |
| `std.tasks.Tasks.carrier_limit()` | Maximum jobs that can hold a carrier thread at once, including blocked jobs |

`width()` is a dynamic target, not a strict concurrency ceiling. `BLOOD_THREADS` sets it directly when it is a decimal in `1..=4096`; `0`, invalid values, and values above 4096 are ignored and fall back to the CPU count. The value is clamped by `carrier_limit()`. `BLOOD_THREADS` skips CPU-hog loans, while unannounced blocking waits can still lend capacity. On single-threaded `wasm32` targets, `PoolTasks` runs inline with `width() == 1`. `PoolTasks` is gated by the `.Scheduler` capability; tests can provide it through `test_caps`, and `Tasks.Deterministic` compiles in packages with `caps: []`.

:::note PoolTasks is native by design

A test that provides `PoolTasks` and forks real work is a native test; `blood test --engine vm` refuses it. Keep deterministic scheduler tests on `Tasks.Deterministic` and let pool tests exercise real threading without pretending they are virtualized.

:::

## Parallel loops and bounded work combinators

For array-shaped work, use the combinators instead of hand-writing a fork loop. They all need `std.tasks.Tasks`, capture `Shareable` state, and return `Portable` results.

| Call | Behavior |
|---|---|
| `par_map(items, f) -> Vec<U>` | Maps every item once, preserving order; results are in input order |
| `par_for(items, f)` | Visits every item even if the enclosing scope is canceled |
| `par_map_dynamic(items, chunk_len, f)` | Work-steals smaller chunks; useful when item costs vary |
| `par_for_chunks_mut(mut items, chunk_len, f)` | Passes `(chunk_index, disjoint mut slice)`; `chunk_len == 0` traps; canceling skips no chunk |
| `for_n_bounded(n, max_concurrency, f) -> Vec<T>` | Order-preserving loop over `0..n` with a concurrency cap; fills every slot even when canceled |
| `for_n_unordered(n, max_concurrency, f)` | Dynamic indices; stops claiming new indices once the enclosing scope is canceled |
| `all_n(n, max_concurrency, f) -> Result<Vec<T>, E>` | Collects all successes in order; the first `Err` cancels and joins siblings |
| `race_n_ok(n, max_concurrency, f) -> Result<T, E>` | First `Ok` wins and cancels siblings; if all fail, the lowest-index `Err` wins |
| `run_workers(workers, run_one) -> Vec<T>` | Calls `run_one(i)` once per index in `0..workers`, results in index order |
| `parallel_for(workers, f)` | Calls `f(i)` once per index in `0..workers` |

`for_n_bounded` and `for_n_unordered` cap their runtime worker count at 64 and require `max_concurrency > 0`. `run_workers` and `parallel_for` split large worker counts into contiguous runs: no index is skipped or repeated, but indices within one run run one after another, so a callback must not wait on another index when there are more workers than runs. `workers == 0` does nothing, and `workers == 1` runs inline.

```blood title="src/par_map_tests.blood"
namespace demo

test "parallel map keeps item order" {
    let items: Vec<u64> = [1u64, 2u64, 3u64, 4u64]
    let squared = provide { std.tasks.PoolTasks } {
        std.tasks.par_map(items.view_of(), |x: u64| -> u64 { x * x })
    }
    assert squared.len() == 4u64
    assert squared[0] == 1u64 && squared[1] == 4u64
    assert squared[2] == 9u64 && squared[3] == 16u64
}
```

```blood title="src/for_n_tests.blood"
namespace demo

test "bounded loop preserves index order" {
    let out: Vec<u64> = provide { std.tasks.PoolTasks } {
        std.tasks.for_n_bounded<u64>(10u64, 3u64, |i: u64| -> u64 { i * 2u64 })
    }
    assert out.len() == 10u64
    assert out[0] == 0u64 && out[9] == 18u64
}
```

The closure passed to `par_map` and friends runs in a parallel closure. It captures only thread-safe bindings and may reach a `shareable` ambient service. Returning owned `str` values built on workers needs an arena shared with the call, as the standard library tests show with `provide { Arena, std.tasks.Tasks = std.tasks.PoolTasks } { par_map(...) }`. If a callback itself calls `needs { std.tasks.Tasks }` helpers, nesting works: the pool helps with inner work while outer workers wait.

:::tip Pick the cap from the work, not from the CPU count

`scope(max_concurrency = N)` and `for_n_bounded(..., N, ...)` bound a specific fan-out, while `Tasks.width()` describes how many runnable tokens the pool targets. For CPU-bound work, a scope with `N` equal to `width()` or a small multiple is sensible. For blocking work, choose a modest cap so blocked tasks do not starve the pool; channels, mutexes, and most `std.sys` waits lend their token while threads remain, but most `std.os` calls and C calls do not. Do not spawn one task per request without a cap unless you have measured the memory and thread cost.

:::

## Deterministic scheduling and virtual time

`std.tasks.Tasks.Deterministic` is the test scheduler. Under `blood test --engine vm`, each `fork` is a cooperative fiber and the scheduler draws its next runnable fiber from a seed. `std.tasks.fiber_seed(seed)` sets that seed, so one seed replays one interleaving exactly. Native runs of `Tasks.Deterministic` execute forks inline on the calling thread: `width()` is always `1`, `carrier_limit()` is `64`, the first race arm can beat a shorter sleep, and `SimClock` stays at zero and skips sleeps. Run timing-sensitive tests with `--engine vm`.

`std.tasks.SimClock` is a layer for `std.sys.Clock` that moves time with the deterministic scheduler. Under VM fibers, `std.sys.Clock.now()` and `std.sys.Clock.sleep()` use the VM's virtual clock, and `std.tasks.sleep` waits in virtual time too. This test derives from the core deterministic task tests:

```blood title="src/simclock_tests.blood"
namespace demo

test "virtual time advances under deterministic tasks" {
    provide { std.tasks.Tasks = std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
        let slept = scope {
            let t = fork {
                let start = std.sys.Clock.now()
                std.sys.Clock.sleep(std.time.seconds(3600))
                std.sys.Clock.now() - start
            }
            t.join_ok()
        }
        assert slept == 3_600_000_000_000u64
    }
}
```

```bash title="Terminal"
blood test --engine vm -k "virtual time advances"
```

Under `--engine vm`, the hour passes instantly in virtual time and `slept` is exactly 3,600,000,000,000 nanoseconds. Without the VM engine, `SimClock` stays at zero and skips sleeps, so `slept` is 0. This is not a timing benchmark; it is a check that time-dependent code observes the same virtual clock that the scheduler uses.

`std.sys.Clock.Test` is the other test clock, and it works with any scheduler including `PoolTasks`. It starts at zero; `Clock.Test.advance(d)` adds to the reading, `sleep(d)` advances it immediately, `set_step(d)` makes each later `now` or `wall` add `d` after returning, `reset()` returns to zero, and `reading()` peeks without stepping:

```blood title="src/clock_fork_tests.blood"
namespace demo

test "a test clock advances inside forked work" {
    provide { std.tasks.Tasks = std.tasks.PoolTasks, std.sys.Clock.Test } {
        std.sys.Clock.Test.advance(std.time.nanos(100u64))
        let now = scope {
            let t = fork {
                std.sys.Clock.sleep(std.time.nanos(25u64))
                std.sys.Clock.now()
            }
            t.join_ok()
        }
        assert now == 125u64
        assert std.sys.Clock.Test.reading() == 125u64
    }
}
```

Use `SimClock` when the clock must agree with `std.tasks.sleep` and the deterministic fiber scheduler; use `Clock.Test` when you want an explicit, manually driven clock in host code or under `PoolTasks`. The [deterministic services lesson](deterministic-tests-services.html) covers `Clock.Test`, `Env.Test`, and `MemFs` in detail.

Seeds make schedules repeatable across runs. A test that takes `(seed: u64)` runs seeds 0 through 7 by default; `--seed S` runs one seed, `--seeds START:COUNT` runs a range, and `--fuzz N` or `--fuzz 30s` searches for a failing input. Keep the seed in the test name or parameter and call `std.tasks.fiber_seed(seed)` before entering the deterministic scope:

```blood title="src/schedule_seed_tests.blood"
namespace demo

fn reply(name: str, ms: i64) -> str needs { std.tasks.Tasks } {
    let _ = try {
        std.tasks.sleep(std.time.millis(ms))?
        true
    } catch {
        std.tasks.Cancelled {} => false
    }
    name.clone()
}

test "the shorter sleep wins for every schedule seed" (seed: u64) {
    std.tasks.fiber_seed(seed)
    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            reply("primary", 40),
            reply("replica", 10),
        }
        assert source == "replica"
    }
}
```

```bash title="Terminal"
blood test --engine vm --seeds 0:8 -k "shorter sleep wins"
```

:::trap Real services make a deterministic test native

A test that uses `PoolTasks` forks, real files, real clocks, or a network service cannot run on the pure VM engine; `--engine vm` refuses it. If a deterministic test starts behaving differently between `blood test` and `blood test --engine vm`, check for an accidental host service or a `PoolTasks` layer. Keep pure scheduler tests pure, and test real IO in separate native tests.

:::

## Waker and event-loop tests

`std.sys.Waker` is a `Shareable + Portable` wake handle attached to a `std.sys.Poller`. It is how an event loop crosses threads: call `p.waker(token)` to attach a wake channel to a poller, hand copies to other tasks with `share()`, and call `wake()` when work is ready. Multiple `wake()` calls before the next poll coalesce into one wake event (an `eventfd` write or `kqueue` trigger natively, and an atomic pending bit under `Poll.Test`). `token()`, `is_closed()`, and `signal_count()` inspect the handle; `release(move w)` spends a handle.

`std.sys.Poll.Test` is a mock poller that tests drive without system calls. `std.sys.test_poll_ready` marks a registered descriptor ready, `std.sys.Poll.wait` returns the ready events, and a `Waker` delivers the wake token deterministically.

```blood title="src/waker_tests.blood"
namespace demo

test "a waker wakes poll without a system call" {
    provide { std.sys.Poll.Test } {
        let p = std.sys.Poll.open()?
        let tok = std.sys.WAKE_TOKEN
        let w = p.waker(tok)?
        defer std.sys.Waker.release(move w)
        let out: Vec<std.sys.PollEvent> = Vec.with_capacity(4)
        w.wake()
        w.wake()
        let n = std.sys.Poll.wait(mut p, mut out, .Some(1_000_000_000))?
        assert n == 1u64 && out[0].token == tok && out[0].readable
        assert w.signal_count() == 1u64
        std.sys.Poll.close(mut p)?
    }
}
```

Run that with `blood test -k "waker wakes poll"`; it needs no `Tasks` layer and no OS descriptor. The same `Waker` works with `std.sys.Poll.Live` across real threads; the core tests exercise a native `PoolTasks` fork waking a 5-second `Poll.wait` in under 5 milliseconds.

`Waker` is for poller event loops, not for general task signaling. To hand a value or a cancellation signal between tasks, use `std.sync.Channel`, `CancelSource`, or `WaitFlag` instead. Keep `wake()` and `release()` outside mutex critical sections; lockdep reports `Waker.wake called while holding mutex` as a defect.

## Reproducible concurrency tests

A reproducible concurrency test keeps four things explicit: the scheduler (`Tasks.Deterministic` or `PoolTasks`), the clock (`SimClock` or `Clock.Test`), the seed (`fiber_seed(seed)` with a `(seed: u64)` parameter), and the bound (`scope(max_concurrency = N)` or a bounded combinator). Add `@timeout(ms: 2000)` to tests that could hang if a wakeup is lost, and remember that a timeout is a safety net, not a synchronization mechanism.

:::exercise Bound the fan-out and pin the schedule

Write a function `square_sum(n: u64) -> u64 needs { std.tasks.Tasks }` that computes `i * i` for `i` in `0..n` with `for_n_bounded` at concurrency 4, then sums the results. Test it under both `PoolTasks` and `Tasks.Deterministic`. Then add a deterministic test with a `(seed: u64)` parameter that runs two forks incrementing a shared `Atomic<u64>` once each and asserts the final count is always 2 regardless of seed.

:::answer Show the implementation and tests

```blood title="src/bounded_tests.blood"
namespace demo

fn square_sum(n: u64) -> u64 needs { std.tasks.Tasks } {
    let parts: Vec<u64> = std.tasks.for_n_bounded<u64>(n, 4u64, |i: u64| -> u64 { i * i })
    let sum = 0u64
    for x in parts {
        sum = sum + x
    }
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

`for_n_bounded` returns values in index order, so `square_sum(10)` is `0 + 1 + 4 + ... + 81 = 285` under either layer. `PoolTasks` uses real threads; `Tasks.Deterministic` uses the deterministic scheduler. The second test seeds the schedule with `fiber_seed(seed)` and uses `AcqRel` on the atomic fetch-add, so the count is 2 for every seed and every interleaving. Run the sweep with `blood test --engine vm --seeds 0:8 -k "atomic increments"`.

:::
:::

## What comes next

You now have the full concurrency toolkit: structured scopes, racing and cancellation, channels and shared state, bounded pools, and deterministic scheduling. Continue with the [standard library tour](std-tour.html) for the rest of `std`, or see the [command-line capstone](capstone-cli.html) and [JSON API capstone](capstone-json-api.html) for complete programs that combine these pieces.
