Concurrent work in Blood is structured: tasks are spawned inside a scope, the scope waits for every task before it returns, and a task cannot outlive the lexical block that created it. That sounds restrictive until you need cleanup to finish, errors to join, or cancellation to be complete. This lesson covers `std.tasks.Tasks`, `fork`, task return values, failures inside tasks, shared scope state, and the cleanup guarantees you get when a scope exits or cancels.

## Tasks and the Tasks service

Task code declares the service it needs:

```blood title="src/orders.blood"
namespace demo

pub fn total(qty: u64) -> u64 needs { std.tasks.Tasks } {
    scope {
        let a = fork { qty * 2u64 }
        let b = fork { qty + 10u64 }
        std.tasks.Task.join_ok(move a) + std.tasks.Task.join_ok(move b)
    }
}

test "two tasks add up" {
    provide { std.tasks.Tasks.Deterministic } {
        assert total(5u64) == 25u64
    }
}
```

`fork { expr }` creates a linear `Task<T, E>` whose `T` is the expression's type. Here both tasks are infallible, so each is a `Task<u64, NoError>`. `Task.join_ok(move t)` consumes the handle and returns the value. `Task.join(move t)` returns a `Result<T, E>` when the task can fail.

`Tasks` is a service, so the caller decides how tasks run. In programs and tests you provide `std.tasks.PoolTasks` for OS threads, or `std.tasks.Tasks.Deterministic` for tests. In a binary, `main` provides `PoolTasks` around the task code and does not list `Tasks` in its own `needs`, because it does not call task operations directly. On `wasm32`, `PoolTasks` runs inline with `width() == 1`.

A `fork` must appear inside a scope. It cannot be spawned in a plain function body or allowed to escape its block. The scope owns the task's lifetime, and the task handle is linear: leaving it unjoined is refused with `linear_not_consumed`. Join it with `Task.join` or `Task.join_ok`, or consume it with `Task.cancel`.

`Task.is_finished(t)` is a non-blocking check for a published outcome. It returns `false` while the task is queued or running, and also in cases such as a trapped task, so do not spin on it as a completion primitive. It does not consume the handle; you still call `join` or `cancel` to free the outcome and satisfy the linear type.

## Scopes wait for every task

`scope { ... }` is an expression: it returns the last expression in its body, and it does not return until every task forked inside it has finished. `scope(max_concurrency = N)` adds a bound of `N` concurrent child tasks; `N` must be an integer literal. The cap applies to forks made by this scope's owner, and waiting forks may run queued work. The [pools lesson](pools-deterministic-scheduling.html) covers the scheduler behavior.

```blood title="src/scope_tests.blood"
namespace demo

test "a scope returns the value of its body" {
    provide { std.tasks.Tasks.Deterministic } {
        let sum = scope(max_concurrency = 2) {
            let a = fork { 20u64 + 22u64 }
            let b = fork { 10u64 + 11u64 }
            std.tasks.Task.join_ok(move a) + std.tasks.Task.join_ok(move b)
        }
        assert sum == 63u64
    }
}
```

A nested scope has its own frame and token, but it inherits cancellation from enclosing scopes: cancelling an outer token reaches every descendant scope, while cancelling an inner token does not cancel its parent. A task's failure does not silently disappear on scope exit. If you never join a fallible task, you lose its error; call `join` and handle the `Result`. If a task fails, the scope still waits for its siblings and their cleanup before returning or propagating the failure.

Canceling discards a task's outcome, so `Task.cancel` requires both `T` and `E` to be discardable. A task whose result is linear is consumed only by `Task.join` or `Task.join_ok`.

:::trap Task.cancel cancels the enclosing scope, not one task

There is no per-task cancellation in Blood 0.0.27. `Task.cancel(move t)` marks the task's entire enclosing scope canceled, wakes cancellation-aware waits in that scope, and returns without joining. To cancel an independent group of work, put that work in its own nested `scope { ... }` and cancel from inside it. A scope exit still waits for every canceled task to finish its cleanup.

:::

## Failures, cancellation, and cleanup

Errors in a task are captured in the task's result type. A task body can use `?` when it fails with the declared error; the error comes back through `Task.join`:

```blood title="src/error_tests.blood"
namespace demo

struct Boom { code: u64 }

fn fail_with(code: u64) -> u64 fails { Boom } { fail Boom { code } }

test "a failing task reports its error on join" {
    provide { std.tasks.Tasks.Deterministic } {
        let got = scope {
            let t = fork { fail_with(7u64)? }
            match std.tasks.Task.join(move t) {
                std.Result.Ok { value } => value,
                std.Result.Err { error } => error.code,
            }
        }
        assert got == 7u64
    }
}
```

`all { a, b }` is the join-all combinator. Each arm may have a different success type, and the result is a tuple. When an arm fails, `all` cancels and joins its siblings, runs their cleanup, and propagates the failure. This test pattern mirrors the runtime tests: the failing arm's error reaches the catch, and the sibling's `defer` still runs once.

```blood title="src/all_tests.blood"
namespace demo

struct Boom { code: u64 }

fn fail_with(code: u64) -> u64 fails { Boom } { fail Boom { code } }

test "a failure cancels the sibling and runs its defer" {
    provide { std.tasks.Tasks.Deterministic } {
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
            Boom { code } => code
        }
        assert got == 7u64
        assert std.sync.Atomic.into_inner(move cleaned) == 1u64
    }
}
```

Cancellation is cooperative. `std.tasks.sleep` fails `Cancelled` when its scope is canceled, and a canceled scope still waits for the task to unwind and run its `defer`s. The next example uses virtual time, so run it with the VM engine:

```blood title="src/cancel_tests.blood"
namespace demo

test "a cancelled task still runs its defer before the scope returns" {
    provide { std.tasks.Tasks.Deterministic } {
        let cleaned = std.sync.Atomic.new(0u64)
        scope {
            let tok = std.tasks.scope_token()
            let t = fork {
                defer { let _ = cleaned.fetch_add(1u64, std.sync.Ordering.AcqRel) }
                try {
                    std.tasks.sleep(std.time.seconds(60))?
                    false
                } catch {
                    std.tasks.Cancelled {} => true
                }
            }
            tok.cancel()
            assert t.join_ok()
        }
        assert std.sync.Atomic.into_inner(move cleaned) == 1u64
    }
}
```

```bash title="Terminal"
blood test --engine vm -k "cancelled task still runs its defer"
```

`scope_token()` returns a `CancelToken` for the current scope. Calling `cancel()` on it cancels the scope and its nested scopes, so a task hearing it through `std.tasks.sleep` or `CancelToken.wait` can unwind and clean up. A `CancelToken` also exposes `is_cancelled()`, `wait()`, and `wait_timeout(ns)`.

Cleanup has a native subtlety worth knowing: inside a native `defer` or `errdefer`, outer cancellation is masked for `std.tasks.sleep` and blocking channel operations, so cleanup can finish. A fresh `scope` opened inside cleanup still hears its own cancellation, and `with_timeout` inside cleanup still enforces its own deadline. That masking is the reason a canceled scope can safely wait for cleanup instead of cutting it short.

## What fork captures and shares

`fork` bodies are concurrent closures, so the compiler checks what they capture. Plain bits are snapshotted by value. A borrowed capture must be `Shareable` and is borrowed, not moved. Moving a non-copy or linear outer local into a concurrent arm is rejected with `worker_violation`, even when the type is `Portable`.

Use the ownership tools that fit the job:

- Borrow `Shareable` state such as `std.sync.Mutex`, `std.sync.Atomic`, or `std.sync.Shared` across scoped forks.
- For `Shared<T>`, call `.share()` inside the fork and release the handle when done, or borrow it through a helper.
- Transfer ownership through a `std.sync.Channel<T>`, which moves the value to the consumer.
- Return a `Portable` value from the task and join it.

[A shared cancellation source](racing-cancellation-timeouts.html) goes further than a lexical scope token: `CancelSource` is refcounted, can be shared across tasks, scopes, and channels, and is closed with `CancelSource.close`. Scope tokens stay tied to one lexical scope and are the right default.

:::trap A move into fork is a compile error, not a race

If the compiler rejects a capture with `worker_violation`, do not work around it by copying a raw address or moving the value into the task. Either borrow a `Shareable` value, share an explicit `Shared` handle, or send the value through a channel. The capture rules are what keep structured scopes free of hidden data races.

:::

:::exercise A two-task lookup with cleanup

Write a function `load_pair(a: u64, b: u64) -> u64 needs { std.tasks.Tasks }` that forks two lookups, each of which doubles its input, and returns their sum. Put it in a scope and provide `Tasks.Deterministic`. Then add a fallible variant where the second lookup fails with a `Boom` error and prove that the first task's `defer` still runs.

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

The first test uses only infallible tasks, so `join_ok` returns each value directly. In the second test, the failing arm's error propagates through `all`; the sibling is canceled and joined, its `defer` runs before the scope unwinds, and the error reaches the `catch`. If both tasks return values and you want to inspect each error yourself, join them separately and match each `Result`.

:::
:::

## What comes next

You can now spawn tasks inside scopes, return values through `Task.join` and `Task.join_ok`, handle task failures, and rely on scopes to wait for cleanup. Next, [Racing, cancellation, and timeouts](racing-cancellation-timeouts.html) shows how to take the first result, cancel the rest, and put a deadline on a group of tasks. For synchronization between tasks, continue to [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html).
