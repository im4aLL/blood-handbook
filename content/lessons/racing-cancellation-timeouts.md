Blood provides `race`, `race_ok`, `with_timeout`, and cancellation tokens inside structured scopes. Losing arms are always canceled, joined, and cleaned up before the expression returns.

## race and race_ok

```blood
let source = race {
    { std.tasks.sleep(std.time.millis(40))?; "primary" },
    { std.tasks.sleep(std.time.millis(10))?; "replica" },
} // "replica"
```

```bash title="Terminal"
blood test --engine vm -k "faster replica"
```

`race_ok` ignores failing arms until one succeeds; if all fail, it raises the first error in source order:

```blood
let winner: u64 = race_ok {
    { fail ArmError { code: 1 } },
    41,
} // 41
```

| Combinator | First success | First failure | All fail |
|---|---|---|---|
| `race { a, b }` | Wins; cancels rest | Wins and propagates; cancels rest | Propagates one error |
| `race_ok { a, b }` | Wins; cancels rest | Ignored while siblings run | First error in source order |

:::trap race returns failures too
A fast error wins `race` and cancels arms that would have succeeded. Use `race_ok` when a failing replica should be ignored.
:::

## Cancellation tokens and CancelSource

```blood
scope {
    let tok = std.tasks.scope_token()
    let t = fork {
        try {
            std.tasks.sleep(std.time.seconds(60))?
            "finished"
        } catch {
            std.tasks.Cancelled {} => "canceled"
        }
    }
    tok.cancel()
    let status = t.join_ok() // "canceled"
}
```

`CancelToken` exposes `is_cancelled()`, `cancel()`, `wait()`, and `wait_timeout(ns)` (`true` if canceled, `false` on timeout). It cancels its scope and all nested scopes.

| Woken by cancellation | Not woken by cancellation |
|---|---|
| `std.tasks.sleep` | `Semaphore.acquire` |
| `CancelToken.wait` / `wait_timeout` | `Latch.wait` (use `wait_timeout`) |
| `WaitFlag.wait_cancel` | `Barrier.wait` (no timeout) |
| `Channel.recv` / `Channel.send` (acts closed; channel stays open) | `Mutex.with` / `Shared.with_mutex` |
| `wait_any` on native targets (not VM fibers) | |
| `Net` / `Unix` peer waits outside `defer`/`errdefer` (`ECANCELED`) | |

For cancellation that crosses scopes, use the linear, refcounted `CancelSource`:

```blood
let src = std.tasks.CancelSource.new()
let tok = src.token()
src.cancel()
let is_done = src.is_cancelled() && tok.is_cancelled() // true
tok.wait()
std.tasks.CancelSource.close(move src)
```

Share across scopes with `src.share()` through a `Channel<CancelSource>`. Closing a handle does not cancel while another remains, and the compiler forbids closing while a borrowed token is live.

## Timeouts and deadlines

```blood
let outcome: u64 = try {
    with_timeout(std.time.millis(25)) {
        std.tasks.sleep(std.time.seconds(5))?
        1u64
    }
} catch {
    std.tasks.Timeout {} => 2u64   // deadline expired
    std.tasks.Cancelled {} => 3u64 // parent scope canceled
} // 2
```

```bash title="Terminal"
blood test --engine vm -k "with_timeout cancels"
```

- A zero or negative `std.time.Duration` fails `Timeout` immediately without running the body.
- Parent cancellation raises `std.tasks.Cancelled`, not `Timeout`.
- Deadlines require concurrent `Tasks`: VM fibers (`Tasks.Deterministic` + `--engine vm`) or native `PoolTasks`. Under native `Tasks.Deterministic`, forks run inline and cannot preempt a blocking body.

Per-wait timeout APIs return a value instead of raising:
- `Channel.recv_timeout(timeout_ns)` returns `Result<T, RecvTimeoutError>` (`.Timeout` / `.Closed`).
- `WaitFlag.wait_timeout(timeout_ns)` and `CancelToken.wait_timeout(timeout_ns)` return `bool`.
- `Semaphore.acquire_timeout(n, duration)` and `Latch.wait_timeout(duration)` bound non-cancelable waits.

:::note Whole-body vs per-wait timeouts
`with_timeout` cancels a body's scope, waits for cleanup, and raises `Timeout`. The `_timeout` methods bound a single wait and return a value.
:::

## Structured cleanup and seeded schedules

```blood
let cleaned = std.sync.Atomic.new(0u64)
let winner: Vec<u64> = race {
    {
        defer { let _ = cleaned.fetch_add(1u64, std.sync.Ordering.AcqRel) }
        [10u64, 20u64]
    },
    {
        defer { let _ = cleaned.fetch_add(10u64, std.sync.Ordering.AcqRel) }
        [30u64, 40u64, 50u64]
    },
}
let total_cleaned = std.sync.Atomic.into_inner(move cleaned) // always 11
```

Under `blood test --engine vm`, `Tasks.Deterministic` runs seeded cooperative fibers with virtual time:

```blood
test "the faster replica wins for every seed" (seed: u64) {
    std.tasks.fiber_seed(seed)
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
blood test --engine vm --seeds 0:8 -k "faster replica"
```

`(seed: u64)` runs seeds 0..7 by default (`--seed S`, `--seeds START:COUNT`, `--fuzz N`, `--fuzz 30s`). Failures print a `bt1_` token replayed with `blood test --replay TOKEN`.

:::tip Pin the seed instead of sleeping
Keep a failing `seed` in a regression test with `std.tasks.fiber_seed(seed)`. Without `--engine vm`, `Tasks.Deterministic` runs inline, `SimClock` stays at zero, and `std.tasks.sleep` can block.
:::

:::exercise First success with a deadline

Run `race_ok` inside `with_timeout(std.time.millis(100))`: one arm fails with `ArmError`, the other sleeps 10 ms and returns `41u64`. Add a second test where both fail and assert the first error in source order is raised.

:::answer Show the test

```blood title="src/deadline_tests.blood"
namespace demo

@derive(Copy)
priv struct ArmError { code: u64 }

test "race_ok takes the surviving arm within a deadline" {
    provide { std.tasks.Tasks.Deterministic } {
        let result: u64 = try {
            with_timeout(std.time.millis(100)) {
                race_ok {
                    { fail ArmError { code: 1 } },
                    {
                        std.tasks.sleep(std.time.millis(10))?
                        41u64
                    },
                }
            }
        } catch {
            std.tasks.Timeout {} => 0u64
            std.tasks.Cancelled {} => 0u64
            ArmError { .. } => 0u64
        }
        assert result == 41u64
    }
}

test "race_ok keeps the first error in source order" {
    provide { std.tasks.Tasks.Deterministic } {
        let code: u64 = try {
            let _: u64 = race_ok {
                { fail ArmError { code: 7 } },
                { fail ArmError { code: 9 } },
            }
            0u64
        } catch {
            ArmError { code } => code
        }
        assert code == 7u64
    }
}
```
:::
:::

## What comes next

Continue with [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html) for exchanging values and sharing state, or [Pools and deterministic scheduling](pools-deterministic-scheduling.html) for bounded parallel loops.
