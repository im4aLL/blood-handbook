Blood concurrency is structured: tasks run inside a `scope`, the scope waits for every task before returning, and no task can outlive its scope.

## Forking tasks and the Tasks service

```blood
pub fn total(qty: u64) -> u64 needs { std.tasks.Tasks } {
    scope {
        let a = fork { qty * 2u64 }
        let b = fork { qty + 10u64 }
        std.tasks.Task.join_ok(move a) + std.tasks.Task.join_ok(move b) // 25 for qty = 5
    }
}
```

- `fork { expr }` must appear inside a `scope` and returns a linear `Task<T, E>` (infallible tasks have `E = NoError`).
- Leaving a handle unjoined is refused with `linear_not_consumed`. Consume it with `Task.join(move t)` (`Result<T, E>`), `Task.join_ok(move t)` (`T`), or `Task.cancel(move t)`.
- `Task.is_finished(t)` is a non-blocking peek that does not consume the handle; it returns `false` while running or trapped, so do not spin on it.

| Provider | Where to use |
|---|---|
| `std.tasks.PoolTasks` | Programs and native tests (OS threads; runs inline on `wasm32` with `width() == 1`) |
| `std.tasks.Tasks.Deterministic` | Tests (`blood test --engine vm` runs cooperative fibers) |

`main` provides `PoolTasks` around task code and does not list `Tasks` in its own `needs`.

## Scopes and concurrency caps

```blood
let sum = scope(max_concurrency = 2) {
    let a = fork { 20u64 + 22u64 }
    let b = fork { 10u64 + 11u64 }
    std.tasks.Task.join_ok(move a) + std.tasks.Task.join_ok(move b) // 63
}
```

- `scope { ... }` returns its last expression only after every forked task finishes.
- `scope(max_concurrency = N)` caps concurrent child forks to integer literal `N`; waiting forks may run queued work (see [pools and deterministic scheduling](pools-deterministic-scheduling.html)).
- Nested scopes inherit outer cancellation; canceling an inner scope does not cancel its parent.
- If a task fails, the scope still waits for siblings and their cleanup. Unjoined fallible tasks drop their error, so join and inspect the `Result`.

:::trap Task.cancel cancels the enclosing scope
`Task.cancel(move t)` cancels the entire enclosing scope, wakes cancellation-aware waits, and returns without joining. Put independent work in a nested `scope { ... }` to cancel it separately, and note `T` and `E` must be discardable.
:::

## Failures, all, and cancellation

A task error comes back through `Task.join`:

```blood
let got = scope {
    let t = fork { fail_with(7u64)? }
    match std.tasks.Task.join(move t) {
        std.Result.Ok { value } => value,
        std.Result.Err { error } => error.code, // 7
    }
}
```

`all { a, b }` returns a tuple of heterogeneous results. If any arm fails, it cancels and joins siblings so their `defer`s still run:

```blood
let cleaned = std.sync.Atomic.new(0u64)
let got: u64 = try {
    let _ = all {
        fail_with(7u64)?,
        {
            defer { let _ = cleaned.fetch_add(1u64, std.sync.Ordering.AcqRel) }
            1u64
        },
    }
    0u64
} catch {
    Boom { code } => code // 7; cleaned is 1
}
```

Cancellation is cooperative via `scope_token()` (`CancelToken`: `cancel()`, `is_cancelled()`, `wait()`, `wait_timeout(ns)`):

```blood
scope {
    let tok = std.tasks.scope_token()
    let t = fork {
        try {
            std.tasks.sleep(std.time.seconds(60))?
            false
        } catch {
            std.tasks.Cancelled {} => true // woken by tok.cancel()
        }
    }
    tok.cancel()
    let cancelled = t.join_ok() // true
}
```

```bash title="Terminal"
blood test --engine vm -k "cancelled task still runs its defer"
```

:::note Cleanup masks outer cancellation
On native targets, `defer` and `errdefer` mask outer cancellation for `std.tasks.sleep` and blocking channel waits so cleanup can finish. A fresh `scope` or `with_timeout` inside cleanup keeps its own cancellation and deadline.
:::

## What fork captures and shares

- Plain bits are snapshotted by value.
- Borrowed captures must be `Shareable` (such as `std.sync.Mutex`, `std.sync.Atomic`, or `std.sync.Shared`).
- Moving a non-copy or linear local into a `fork` is rejected with `worker_violation`.

| Need | Pattern |
|---|---|
| Shared mutable state in one scope | Borrow `Mutex` or `Atomic` |
| Shared state beyond a scope | Call `s.share()` on `Shared<T>` and release when done |
| Move ownership to a consumer | Send through `std.sync.Channel<T>` |
| Return a result to the caller | Return a `Portable` value and join |

For cancellation shared across scopes, use `CancelSource` ([racing, cancellation, and timeouts](racing-cancellation-timeouts.html)).

:::exercise A two-task lookup with cleanup

Write `load_pair(a: u64, b: u64) -> u64 needs { std.tasks.Tasks }` that forks two lookups doubling their inputs and returns their sum under `Tasks.Deterministic`. Add a fallible `all` test where the second lookup fails with `Boom` and the first task's `defer` still runs.

:::answer Show the functions and test

```blood title="src/lookup_tests.blood"
namespace demo

struct Boom { code: u64 }

fn load_pair(a: u64, b: u64) -> u64 needs { std.tasks.Tasks } {
    scope {
        let left = fork { a * 2u64 }
        let right = fork { b * 2u64 }
        std.tasks.Task.join_ok(move left) + std.tasks.Task.join_ok(move right)
    }
}

fn load_checked(b: u64, bad: bool) -> u64 fails { Boom } {
    if bad { fail Boom { code: b } }
    b * 2u64
}

test "two lookups sum" {
    provide { std.tasks.Tasks.Deterministic } {
        assert load_pair(3u64, 4u64) == 14u64
    }
}

test "a failed arm cancels its sibling and still runs cleanup" {
    provide { std.tasks.Tasks.Deterministic } {
        let cleaned = std.sync.Atomic.new(0u64)
        let code: u64 = try {
            let _ = all {
                {
                    defer { let _ = cleaned.fetch_add(1u64, std.sync.Ordering.AcqRel) }
                    load_checked(5u64, false)?
                },
                load_checked(9u64, true)?,
            }
            0u64
        } catch {
            Boom { code } => code
        }
        assert code == 9u64
        assert std.sync.Atomic.into_inner(move cleaned) == 1u64
    }
}
```
:::
:::

## What comes next

Continue with [Racing, cancellation, and timeouts](racing-cancellation-timeouts.html) for deadlines and first-result combinators, or [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html) for inter-task communication.
