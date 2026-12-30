Sometimes you do not want every task to finish: you want the first answer, or the first successful answer, or an answer before a deadline. Blood gives you `race`, `race_ok`, `with_timeout`, and cancellation tokens for those jobs, all inside the same structured scopes you met in the previous lesson. The important part is what happens to the losers: they are canceled, joined, and their cleanup runs before the expression returns.

## Race to the first result

`race { a, b }` runs its arms concurrently and returns the first result. The first result can be a value or a failure: if an arm fails before another arm succeeds, `race` propagates that failure and cancels the remaining arms. If every arm fails, one of the errors is propagated. The site's concurrency exhibit shows the same shape with four simulated requests: `all` waits for all four and cancels the rest when one fails, `race` takes the first result including an error, `race_ok` takes the first success, and `scope(max_concurrency = 2)` runs at most two at a time and joins all four.

The README's race example uses `Tasks.Deterministic` and `std.tasks.sleep`, so the shorter sleep wins under virtual time:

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

`race_ok { a, b }` changes the rule to "first success":

- A failing arm does not cancel its siblings; it is recorded and the remaining arms keep running.
- The first successful arm wins, canceling and joining the rest.
- If every arm fails, `race_ok` raises the first error in source order.

```blood title="src/race_ok_tests.blood"
namespace demo

@derive(Copy)
priv struct ArmError { code: u64 }

test "race_ok keeps the first success" {
    provide { std.tasks.Tasks.Deterministic } {
        let winner: u64 = race_ok {
            { fail ArmError { code: 1 } },
            41,
        }
        assert winner == 41u64
    }
}

test "race_ok raises the first error in source order when every arm fails" {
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

:::trap race returns failures too

If you want the first answer regardless of success, use `race`. If you want a failing replica to be ignored while another replica keeps trying, use `race_ok`. With `race`, a fast error can win the whole race and cancel the arm that would have succeeded.

:::

Both combinators are structured: they cancel losing arms and wait for them to finish before returning. A loser that is sleeping, waiting on a channel, or checking a cancellation token unwinds, runs its `defer`s, and drops owned values. The race cannot return while a loser is still cleaning up.

## Cancellation tokens and what they wake

Cancellation is cooperative. Code observes it either by checking a `CancelToken` or by calling a wait that understands cancellation. Every scope has a token:

```blood title="src/cancel_tests.blood"
namespace demo

test "cancelling a scope wakes its sleeper" {
    provide { std.tasks.Tasks.Deterministic } {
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
            assert t.join_ok() == "canceled"
        }
    }
}
```

```bash title="Terminal"
blood test --engine vm -k "cancelling a scope wakes its sleeper"
```

`CancelToken` exposes `is_cancelled()`, `cancel()`, `wait()`, and `wait_timeout(ns)`. `wait()` parks until the token's scope is canceled; `wait_timeout(ns)` returns `true` if canceled and `false` on timeout. Canceling a token cancels its scope and all nested scopes. A token is strictly scope-bound: it stays valid for the scope frame that made it.

Cancellation wakes the waits that support it. This list comes from the concurrency guide:

| Woken by cancellation | Not woken by cancellation |
|---|---|
| `std.tasks.sleep` | `Semaphore.acquire` |
| `CancelToken.wait` and `wait_timeout` | `Latch.wait` (use `wait_timeout`) |
| `WaitFlag.wait_cancel` | `Barrier.wait` (no timeout) |
| `Channel.recv` and `Channel.send` | |
| `wait_any` on native targets (not VM fibers) | |
| `Net` and `Unix` peer waits, outside `defer` and `errdefer` | |

A canceled channel wait behaves as if the channel were closed while leaving the channel itself open. A canceled `std.sys.Net` or Unix wait normally fails `std.sys.IoError` with kind `.Other { code: std.os.ECANCELED }`. `Mutex.with`, `Shared.with_mutex`, `Semaphore.acquire`, `Latch.wait`, and `Barrier.wait` are not cancellation-aware waits. Keep critical sections short and never hold a mutex while waiting on cancellation-aware work.

When cancellation must cross a scope boundary, use `CancelSource`. It is a refcounted, linear handle that is not tied to one lexical scope. `CancelSource.new()` creates it, `share()` mints another owning handle, `token()` borrows a token tied to the handle, `cancel()` marks it canceled, and `is_cancelled()` checks it. Close every handle with `CancelSource.close(move s)`; closing a handle does not cancel while another handle remains, and the compiler refuses closing a source while a borrowed token is still live.

```blood title="src/cancel_source_tests.blood"
namespace demo

test "a cancellation source wakes a waiter" {
    let src = std.tasks.CancelSource.new()
    provide { std.tasks.Tasks.Deterministic } {
        let tok = src.token()
        assert !tok.is_cancelled()
        src.cancel()
        assert src.is_cancelled() && tok.is_cancelled()
        tok.wait()
    }
    std.tasks.CancelSource.close(move src)
}
```

To hand cancellation to another task or scope, share the source first (`src.share()`) and send that handle through a `Channel<CancelSource>`, or borrow the source directly across a scoped fork when the compiler sees it as `Shareable`.

## Timeouts and deadlines

`with_timeout(d) { ... }` runs a body with a deadline of type `std.time.Duration`. If the body finishes first, its value or failure is returned. If the deadline expires first, `with_timeout` cancels the body, waits for it to finish, and fails `std.tasks.Timeout`. A duration of zero or a negative duration fails `Timeout` immediately without running the body at all.

```blood title="src/timeout_tests.blood"
namespace demo

test "with_timeout cancels a slow body and fails Timeout" {
    provide { std.tasks.Tasks.Deterministic } {
        let outcome: u64 = try {
            with_timeout(std.time.millis(25)) {
                std.tasks.sleep(std.time.seconds(5))?
                1u64
            }
        } catch {
            std.tasks.Timeout {} => 2u64
            std.tasks.Cancelled {} => 3u64
        }
        assert outcome == 2u64
    }
}
```

```bash title="Terminal"
blood test --engine vm -k "with_timeout cancels"
```

Parent cancellation is reported as cancellation, not as a timeout: if the enclosing scope is already canceled or is canceled while `with_timeout` waits, the body sees `std.tasks.Cancelled` and that failure propagates. Catching both variants, as above, keeps your error handling honest.

Deadline cancellation requires concurrent `Tasks`. Under the BIR VM's cooperative fibers (`Tasks.Deterministic` with `--engine vm`) and under native `PoolTasks`, a timer task can run while the body waits. Under native `Tasks.Deterministic`, forks run inline, and when a pool falls back to inline execution under exhaustion, a blocking or long-running body cannot be preempted by the timer. Use the VM engine in tests when the deadline is the point of the test.

For individual waits, prefer the explicit timeout APIs when they fit the shape of the problem:

- `Channel.recv_timeout(timeout_ns)` returns `Result<T, RecvTimeoutError>` with `.Timeout` or `.Closed`.
- `WaitFlag.wait_timeout(timeout_ns)` and `CancelToken.wait_timeout(timeout_ns)` return `bool`.
- `Semaphore.acquire_timeout(n, duration)` and `Latch.wait_timeout(duration)` bound their waits, which is required for semaphores, latches, and barriers because cancellation does not wake them.

:::note Timeout versus timeout budget

`with_timeout` is a whole-body deadline: it cancels the body's scope, waits for cleanup, and then raises `Timeout`. The `_timeout` variants are per-wait deadlines that return a value instead of raising. Mixing them is normal: use a per-wait timeout for a lock or latch, and `with_timeout` for a group of tasks whose whole result has a budget.

:::

## Structured cleanup and deterministic tests

A race arm's `defer` runs whether the arm wins or loses, even when the winning result is an error. This test from the core task tests checks both arms' cleanup with an atomic counter:

```blood title="src/race_cleanup_tests.blood"
namespace demo

test "every race arm runs its defer" {
    provide { std.tasks.Tasks.Deterministic } {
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
        assert winner.len() == 2u64 || winner.len() == 3u64
        assert std.sync.Atomic.into_inner(move cleaned) == 11u64
    }
}
```

The winner can be either arm depending on the schedule, so the test accepts both lengths. The cleanup count is always 11, because the loser is not abandoned: it is canceled, joined, and its defer runs exactly once. The same guarantee applies to an error win and to a `with_timeout` body that is canceled at its deadline.

For tests, `Tasks.Deterministic` is the reproducible scheduler. Under `blood test --engine vm`, each `fork` runs as a cooperative fiber, `std.tasks.sleep` waits in virtual time, and the same seed replays the same interleaving. Seed the schedule with `std.tasks.fiber_seed(seed)` and sweep seeds from a test parameter:

```blood title="src/seed_tests.blood"
namespace demo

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

A test that takes `(seed: u64)` runs seeds 0 through 7 by default; `--seed S` runs one seed, `--seeds START:COUNT` runs a range, and `--fuzz N` or `--fuzz 30s` searches for a failing input. A failing seeded test prints a `bt1_` token that can be replayed with `blood test --replay TOKEN` under the same engine.

:::tip Pin the seed when a schedule matters

If a concurrency bug only appears under one interleaving, keep the failing seed in a regression test by calling `std.tasks.fiber_seed(seed)` before the work and keeping the `(seed: u64)` parameter. Do not add a sleep or retry to make a flaky test pass; a schedule that depends on wall-clock timing is not reproducible.

:::

Without `--engine vm`, `Tasks.Deterministic` forks run inline on the calling thread: the first race arm can finish before a shorter sleep matters, `SimClock` stays at zero and skips sleeps, and `std.tasks.sleep` can block. Real services and `PoolTasks` forks can also make a test native, and `--engine vm` refuses tests that need them. Keep pure concurrency tests pure so the VM engine can own the schedule.

:::exercise First success with a deadline

Write a test that runs a `race_ok` inside a `with_timeout`. One arm fails immediately with an `ArmError`; the other sleeps 10 milliseconds and returns `41u64`. The deadline is 100 milliseconds. Assert that the successful arm wins. Then add a second case where both arms fail and prove that the error from the first arm in source order is raised.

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

Run both with `blood test --engine vm`. `race_ok` ignores the immediately failing arm while the other arm sleeps, then returns `41u64` before the 100 ms deadline. In the all-fail case, failures do not cancel each other, and source order picks `code == 7` from the first arm. `with_timeout` would cancel and join the race if the 100 ms deadline expired, raising `Timeout` rather than `Cancelled`.

:::
:::

## What comes next

You can now race tasks, take the first success, cancel work through scope tokens or a `CancelSource`, and enforce deadlines with structured cleanup. Next, [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html) covers how tasks exchange values and share state safely. For bounded parallel work and deterministic schedules at scale, continue with [Pools and deterministic scheduling](pools-deterministic-scheduling.html).
