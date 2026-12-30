Tasks are useful when they can exchange results, pass work, and update shared state without data races. `std.sync` gives Blood four tools for that: channels that move values between tasks, `Mutex` for exclusive access to a value, `Atomic` for lock-free counters and flags, and `Shared` for reference-counted state that outlives a single lexical scope. None of them requires unsafe code.

## Channels move values between tasks

`std.sync.Channel<T>` is a thread-safe MPMC FIFO queue. A positive capacity makes it bounded; `Channel.new<T>(0u64)` or `Channel.unbounded<T>()` makes it growable. `T` must satisfy `?Discard + std.Portable`, so channels can carry owned and linear values as well as plain bits.

Use `try_send` for a non-blocking offer and `try_recv` for a non-blocking take. `send` waits for room, and `recv` waits for an item until the channel is closed and empty, in which case it fails `std.sync.ChannelClosed`.

```blood title="src/channel_tests.blood"
namespace demo

test "bounded channel delivers FIFO and reports full and closed" {
    let ch = std.sync.Channel.new<u64>(2u64)
    assert ch.try_send(10u64).is_ok()
    assert ch.try_send(20u64).is_ok()
    assert ch.try_send(30u64) is .Err(std.sync.SendError.Full { item: 30u64 })
    assert (ch.recv() ?? 0u64) == 10u64
    assert ch.send(30u64).is_ok()
    ch.close()
    assert ch.try_send(40u64) is .Err(std.sync.SendError.Closed { item: 40u64 })
    assert (ch.recv() ?? 0u64) == 20u64
    let rest = std.sync.Channel.into_vec<u64>(move ch)
    assert rest.len() == 1u64 && rest[0] == 30u64
}
```

`try_send` errors `.Full { item }` or `.Closed { item }` and gives the item back, so nothing is lost. `try_recv` returns `.Ok(item)`, `.Err(.Empty)`, or `.Err(.Closed)`. `recv_timeout(timeout_ns)` bounds the wait and returns `Result<T, RecvTimeoutError>` with `.Timeout` or `.Closed`.

`Channel<T>` is linear. `close(ch)` closes the channel to new items and wakes waiters while keeping the handle usable for draining. Consume the handle with `Channel.into_vec(move ch)` when you want the remaining items as a `Vec<T>`, `Channel.close_drain(move ch) { move item => ... }` when `T` is linear and must be disposed, or `Channel.release(move ch)` when `T` is discardable.

For multiple producers, take a `Sink<T>` with `ch.sink()`. `Sink.share(s)` mints another owning handle, `Sink.close(s)` closes the channel for all producers, and `Sink.release(move s)` spends a handle. `Channel.with_receiver` gives an owning `Receiver<T>` for fan-out consumers; `Receiver.share` and `Receiver.release` work the same way. Keep the single owning `Channel<T>` for the final drain and teardown.

```blood title="src/pipeline_tests.blood"
namespace demo

test "a producer task feeds a consumer task" {
    provide { std.tasks.PoolTasks } {
        let ch = std.sync.Channel.new<u64>(2u64)
        let total = scope {
            let producer = fork {
                for i in 1u64..6u64 {
                    let _ = ch.send(i)
                }
                ch.close()
            }
            let consumer = fork {
                let sum = std.sync.Atomic.new<u64>(0u64)
                loop {
                    let item = ch.recv() ?? break
                    let _ = sum.fetch_add(item, std.sync.Ordering.AcqRel)
                }
                std.sync.Atomic.into_inner(move sum)
            }
            let _ = producer.join()
            consumer.join_ok()
        }
        let _ = std.sync.Channel.into_vec<u64>(move ch)
        assert total == 15u64
    }
}
```

The producer closes the channel when it is done. That wakes the consumer, whose `recv` returns `ChannelClosed` and whose `?? break` exits the loop with the accumulated sum. The scope joins both tasks, and the channel is drained and consumed afterward.

:::trap Close inputs before joining

Two ordering rules prevent most channel deadlocks. Close producer inputs before joining the producer tasks, so consumers stop waiting. Drain or release bounded outputs before joining receiver tasks that might be blocked in `send`, so senders can finish. The scope's exit cannot rescue a join that waits on a task blocked behind an unconsumed bounded channel.

:::

Cancellation is part of the channel contract: once the calling task's scope is canceled, a `recv` or `send` that would have to wait answers as if the channel were closed, while the channel itself stays open. Outside that canceled scope, the channel still works normally. On native targets, a channel wait inside `defer` or `errdefer` masks cancellation so cleanup can finish.

## Mutex guards mutable state

`std.sync.Mutex<T>` is an inline, movable, linear lock with no heap allocation. It guards a `T` that satisfies `?Discard + std.Portable`. Create it with `Mutex.new(move value)`, borrow the value under the lock with `m.with { mut v => ... }` or `m.with(|mut v: T| -> R { ... })`, and unwrap it when finished with `Mutex.into_inner(move m)`.

```blood title="src/mutex_tests.blood"
namespace demo

test "a mutex guards a counter" {
    let m = std.sync.Mutex.new<u64>(10u64)
    let got = m.with(|mut v: u64| -> u64 {
        v = v + 32u64
        v
    })
    assert got == 42u64
    assert !m.is_locked()
    assert std.sync.Mutex.into_inner<u64>(move m) == 42u64
}
```

`Mutex.with` loads the value, lends it to the closure as `mut T`, stores it back, and unlocks on both successful return and failure. `try_with` is the same without waiting: it returns `Option<R>`, with `.None` when another holder has the lock. Re-entering a lock from the same task traps rather than deadlocking. A trap that an enclosing `@export` frame catches can poison the lock; poisoned locks trap every later operation and cannot be recovered. Prefer normal failures over trapping inside a critical section.

`Mutex<T>` is `Portable + Shareable` when `T` is `Portable`, and it can be borrowed across scoped forks. Because it is linear, consume it with `Mutex.into_inner(move m)` or store it inside a `Shared<Mutex<T>>`; do not let the handle go out of scope unused.

:::tip Keep the critical section tiny

Do not hold a mutex across a channel operation, a sleep, or any long wait. Other tasks park on the lock, and cancellation does not wake a mutex wait. Update the guarded value, return the result, and do the waiting outside the closure.

:::

## Shared extends lifetimes

`Mutex<T>` and `Atomic<T>` are inline values: they live on the stack of the scope or function that owns them. When state must outlive a lexical scope, cross a channel, or be shared through independent handles, wrap it in `std.sync.Shared<T>`. `Shared<T>` is a linear, atomically reference-counted heap handle. `T` must satisfy `?Discard + std.Portable + std.Shareable`.

Use `Shared.new(move value)` to allocate, `s.share()` to mint another owning handle, `s.with(|v: T| -> R { ... })` to borrow the payload in place, and `Shared.release(move s)` to spend a handle on the last reference. `strong_count()` reports the current handle count. The common case is mutable shared state: `Shared.new_mutex(move value)` returns a `Shared<Mutex<T>>` with the lock inline in the box, and `Shared.with_mutex(s, f)` borrows the value under that lock.

```blood title="src/shared_tests.blood"
namespace demo

test "a shared mutex keeps state across handles" {
    let box = std.sync.Shared.new_mutex<u64>(0u64)
    let other = box.share()
    let first = std.sync.Shared.with_mutex<u64, u64>(box, |mut n: u64| -> u64 {
        n = n + 12u64
        n
    })
    let second = std.sync.Shared.with_mutex<u64, u64>(other, |mut n: u64| -> u64 {
        n = n + 8u64
        n
    })
    assert first == 12u64 && second == 20u64
    assert box.strong_count() == 2u64
    std.sync.Shared.release_mutex<u64>(move other)
    let final_value = match std.sync.Shared.try_unwrap_mutex<u64>(move box) {
        std.Result.Ok { value } => value,
        std.Result.Err { error } => {
            std.sync.Shared.release_mutex<u64>(move error)
            0u64
        }
    }
    assert final_value == 20u64
}
```

`Shared.with_mutex` forwards failures from the closure to the enclosing scope and still writes the value back and unlocks on every exit. `Shared.try_with_mutex` returns `Option<R>` and does not wait when the lock is held. Release handles with the matching function: `Shared.release_mutex(move s)` for `Shared<Mutex<T>>`, `Shared.release(move s)` for `Shared<T>`, and `Shared.release_atomic(move s)` for `Shared<Atomic<T>>`. For linear payloads, `Shared.release_with` and `Shared.release_mutex_with` take a cleanup closure.

`Shared.try_unwrap` and `Shared.try_unwrap_mutex` consume a handle and return the inner value only when it is the sole remaining handle; otherwise they return the handle in the `Err` variant so you can release it later. `Shared<T>` is also the escape hatch for shared state inside `fork`: call `s.share()` inside the task and release the new handle when the task ends, or borrow the source directly when the capture rules allow it.

## Atomics for lock-free counters

`std.sync.Atomic<T>` is an inline, movable atomic cell for `Copy` integer and boolean types: `u8`, `i8`, `u16`, `i16`, `u32`, `i32`, `u64`, `i64`, and `bool`. Create it with `Atomic.new(move v)`, read with `load(order)`, write with `store(v, order)`, and reclaim it with `Atomic.into_inner(move a)`. All widths support `swap` and `compare_exchange`; numeric widths add `fetch_add` and `fetch_sub`, and `fetch_and` and `fetch_or` work on integer and boolean cells. `std.sync.fence(order)` inserts a standalone fence.

```blood title="src/atomic_tests.blood"
namespace demo

test "atomics accumulate across forked tasks" {
    let hits = std.sync.Atomic.new<u64>(0u64)
    provide { std.tasks.PoolTasks } {
        scope {
            let a = fork {
                for _ in 0u64..100u64 {
                    let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel)
                }
            }
            let b = fork {
                for _ in 0u64..100u64 {
                    let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel)
                }
            }
            let _ = a.join()
            let _ = b.join()
        }
    }
    assert std.sync.Atomic.into_inner<u64>(move hits) == 200u64
}
```

`compare_exchange(expected, desired, ok_order, fail_order)` stores the new value only if the cell still equals `expected` and returns `(found_value, stored_bool)`:

```blood
let state = std.sync.Atomic.new<u64>(0u64)
let (seen, stored) = state.compare_exchange(
    0u64,
    1u64,
    std.sync.Ordering.AcqRel,
    std.sync.Ordering.Acquire,
)
assert stored && seen == 0u64
assert state.load(std.sync.Ordering.Acquire) == 1u64
assert std.sync.Atomic.into_inner<u64>(move state) == 1u64
```

The ordering enum is `std.sync.Ordering` with `Relaxed`, `Acquire`, `Release`, `AcqRel`, and `SeqCst`. `Relaxed` orders only the single cell, `Release` publishes prior writes, `Acquire` observes them, `AcqRel` does both for a read-modify-write such as `fetch_add`, and `SeqCst` adds a total order across atoms. When in doubt for a shared flag or counter, `AcqRel` on updates and `Acquire` on reads is a safe, simple choice.

`Atomic<T>` is affine, not linear, and marked `@interior_mut`, so `.clone()` is refused. A standalone `Atomic` drops at scope exit without a drain walk. Borrow it directly across scoped forks, or use `Shared.new_atomic<u64>(0u64)` when the atomic must outlive the scope; `s.with(|a: std.sync.Atomic<u64>| -> u64 { ... })` gives access through the shared handle, and `Shared.try_unwrap_atomic` reclaims the value.

## Choosing the right tool and thread-safety bounds

| Do you need to... | Use | Key facts |
|---|---|---|
| Move items from producers to consumers | `Channel<T>` / `Sink<T>` / `Receiver<T>` | Linear handles; `T: ?Discard + std.Portable`; close inputs before joining; bounded outputs need draining |
| Protect a value inside one scope | `Mutex<T>` | Inline, zero heap, linear; `with`/`try_with`; `into_inner`; unlocks on failure; re-entry and poison trap |
| Share mutable state across scopes or handles | `Shared.new_mutex<T>` / `Shared.with_mutex` | Linear atomic-RC handle; `share`, `release_mutex`, `try_unwrap_mutex` |
| Increment a counter borrowed across a scoped fork | `Atomic<T>` | Inline, affine; supported int/bool types; memory ordering matters |
| Share an atomic beyond one scope | `Shared.new_atomic<T>` | Handle releases with `release_atomic` / `try_unwrap_atomic` |
| Signal without a value across tasks | `Channel<T>` or `WaitFlag` | `WaitFlag.wait_timeout` returns `bool`; no file descriptor |

The compiler enforces the thread-safety bounds instead of relying on convention. `Channel<T>`, `Mutex<T>`, and `Shared<T>` require `Portable` payloads, and `Shared<T>` also requires `Shareable`. `Atomic<T>` requires a supported `Copy` type. These are the language's equivalent of send and sync constraints: `Portable` means the value can cross a thread boundary, `Shareable` means a shared view of it is safe, and `?Discard` keeps linear values usable.

At a `fork`, captured state must be `Shareable` or plain bits copied by value. The compiler rejects moving a non-copy or linear outer local into a task with `worker_violation`; use a shared handle, a channel, or a plain function argument instead. Parallel callbacks from `std.tasks` use the same crossing rules, and foreign calls from workers require a `shareable extern service`. The [ownership lesson](ownership-borrowing.html) and [linear types lesson](linear-types-box-shared.html) cover the underlying model.

:::note No unsafe code required

All of these types are safe APIs: `Channel`, `Mutex`, `Atomic`, and `Shared` seal their internal addresses so user code cannot forge a handle or point a lock at arbitrary memory. You do not need raw pointers, address casts, or an unsafe block to write concurrent Blood. Prefer the safe type that matches your ownership pattern instead of reaching for low-level primitives.

:::

:::exercise Pick the coordination tool

Choose the simplest safe tool for each situation and sketch the key call:

1. A reader task parses lines and a writer task appends them to a file. The parser may be faster than the disk.
2. Two tasks inside one `scope` append to the same `Vec<u64>`.
3. A worker pool increments a shared request counter, and the counter must survive after the scope that created it.

:::answer Show the choices

1. Use a bounded `Channel<str>` or `Channel<Vec<u8>>`: the parser sends, the writer receives, the parser closes its `Sink` when done, and the scope joins both after the writer drains. The bounded capacity gives backpressure instead of unbounded memory growth.
2. Use a `Mutex<Vec<u64>>`: create it with `Mutex.new<Vec<u64>>(Vec.new<u64>())`, let both forks call `m.with(|mut v: Vec<u64>| -> () { v.push(x) })` with their own `x`, join both tasks, then recover the vector with `Mutex.into_inner<Vec<u64>>(move m)`.
3. Use `Shared.new_atomic<u64>(0u64)`: each worker borrows or shares the handle and calls `Shared.with(|c: std.sync.Atomic<u64>| -> u64 { c.fetch_add(1u64, std.sync.Ordering.AcqRel) })`, and the final handle uses `Shared.try_unwrap_atomic` or `Shared.release_atomic`. If the counter only needs to live for one scope, a plain `Atomic<u64>` is lighter.

:::
:::

## What comes next

You can now pass values through channels, guard mutable state with `Mutex`, share state across handles with `Shared`, and update counters with atomics. Continue with [Pools and deterministic scheduling](pools-deterministic-scheduling.html) to combine these tools with bounded parallel loops, work-stealing maps, and reproducible task schedules. For the task and cancellation side of this lesson, review [Tasks and structured scopes](tasks-structured-scopes.html) and [Racing, cancellation, and timeouts](racing-cancellation-timeouts.html).
