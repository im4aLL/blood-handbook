`std.sync` provides four safe primitives for coordinating tasks without unsafe code: `Channel`, `Mutex`, `Shared`, and `Atomic`.

## Channels move values between tasks

```blood
let ch = std.sync.Channel.new<u64>(2u64)
let _ = ch.try_send(10u64) // .Ok(())
let _ = ch.try_send(20u64) // .Ok(())
let full = ch.try_send(30u64) // .Err(SendError.Full { item: 30 })
let first = ch.recv() ?? 0u64 // 10
ch.close()
let closed = ch.try_send(40u64) // .Err(SendError.Closed { item: 40 })
let rest = std.sync.Channel.into_vec<u64>(move ch) // [20]
```

- `Channel.new<T>(cap)` is bounded MPMC FIFO; `0u64` or `Channel.unbounded<T>()` grows. `T: ?Discard + std.Portable`.
- `try_send` returns `.Full { item }` or `.Closed { item }` without losing `item`. `try_recv` returns `.Ok(item)`, `.Err(.Empty)`, or `.Err(.Closed)`.
- `recv_timeout(ns)` returns `Result<T, RecvTimeoutError>` (`.Timeout` or `.Closed`).
- `Channel<T>` is linear. Consume it with `Channel.into_vec(move ch)`, `Channel.close_drain(move ch) { move item => ... }`, or `Channel.release(move ch)`.
- For fan-in/fan-out, use `ch.sink()` (`Sink.share`, `Sink.close`, `Sink.release`) and `Channel.with_receiver` (`Receiver.share`, `Receiver.release`).

```blood
let ch = std.sync.Channel.new<u64>(2u64)
let total = scope {
    let producer = fork {
        for i in 1u64..6u64 { let _ = ch.send(i) }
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
    consumer.join_ok() // 15
}
let _ = std.sync.Channel.into_vec<u64>(move ch)
```

:::trap Close inputs before joining
Close producer inputs before joining producers so consumers wake up, and drain bounded outputs before joining senders. When a task's scope is canceled, waiting `recv`/`send` act as closed while the channel stays open (masked inside native `defer`/`errdefer`).
:::

## Mutex guards mutable state

```blood
let m = std.sync.Mutex.new<u64>(10u64)
let got = m.with(|mut v: u64| -> u64 {
    v = v + 32u64
    v
}) // 42
let final_val = std.sync.Mutex.into_inner<u64>(move m) // 42
```

- `Mutex<T>` is inline, linear, zero-heap, and `Portable + Shareable` when `T: ?Discard + std.Portable`.
- `with` writes the value back and unlocks on return or failure; `try_with` returns `Option<R>` without waiting.
- Re-entry traps, and a trap caught by an `@export` frame poisons the lock permanently.
- Consume with `Mutex.into_inner(move m)` or place inside `Shared<Mutex<T>>`.

:::tip Keep critical sections tiny
Cancellation does not wake a mutex wait. Update the value, return, and do channel or sleep waits outside `with`.
:::

## Shared extends lifetimes

```blood
let box = std.sync.Shared.new_mutex<u64>(0u64)
let other = box.share()
let _ = std.sync.Shared.with_mutex<u64, u64>(box, |mut n: u64| -> u64 {
    n = n + 12u64
    n
})
let second = std.sync.Shared.with_mutex<u64, u64>(other, |mut n: u64| -> u64 {
    n = n + 8u64
    n
}) // 20; box.strong_count() == 2
std.sync.Shared.release_mutex<u64>(move other)
let unwrapped = std.sync.Shared.try_unwrap_mutex<u64>(move box) // .Ok(20)
```

- `Shared<T>` is a linear atomic-RC heap handle for `T: ?Discard + std.Portable + std.Shareable`.
- Use `Shared.new` / `share` / `with` / `release` (and `_mutex` / `_atomic` variants). `release_with` / `release_mutex_with` clean up linear payloads.
- `try_with_mutex` returns `Option<R>`. `try_unwrap` / `try_unwrap_mutex` return the inner value only when it is the sole handle; otherwise `Err` returns the handle.

## Atomics for lock-free counters

```blood
let hits = std.sync.Atomic.new<u64>(0u64)
scope {
    let a = fork { for _ in 0u64..100u64 { let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel) } }
    let b = fork { for _ in 0u64..100u64 { let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel) } }
    let _ = a.join()
    let _ = b.join()
}
let total = std.sync.Atomic.into_inner<u64>(move hits) // 200
```

`compare_exchange(expected, desired, ok_order, fail_order)` returns `(found_value, stored_bool)`:

```blood
let state = std.sync.Atomic.new<u64>(0u64)
let (seen, stored) = state.compare_exchange(0u64, 1u64, std.sync.Ordering.AcqRel, std.sync.Ordering.Acquire)
// stored == true, seen == 0, state.load(.Acquire) == 1
```

- Supports `u8`, `i8`, `u16`, `i16`, `u32`, `i32`, `u64`, `i64`, and `bool`.
- Ops: `load`, `store`, `swap`, `compare_exchange`, `fetch_add`/`fetch_sub` (numeric), `fetch_and`/`fetch_or`, `into_inner`, and `std.sync.fence(order)`.
- `std.sync.Ordering`: `Relaxed`, `Acquire`, `Release`, `AcqRel`, `SeqCst`. Default to `AcqRel` on updates and `Acquire` on reads.
- `Atomic<T>` is affine (not linear) and `@interior_mut` (no `.clone()`). Wrap in `Shared.new_atomic` to outlive a scope.

## Choosing the right tool

| Need | Use | Key rule |
|---|---|---|
| Move items between tasks | `Channel<T>` / `Sink<T>` / `Receiver<T>` | Linear; `T: ?Discard + std.Portable`; close inputs before joining |
| Guard state in one scope | `Mutex<T>` | Inline, linear; `with`/`try_with`/`into_inner` |
| Mutable state across scopes | `Shared.new_mutex<T>` | Linear atomic-RC; `share`/`with_mutex`/`release_mutex`/`try_unwrap_mutex` |
| Lock-free counter in one scope | `Atomic<T>` | Inline, affine; int/bool only |
| Atomic beyond one scope | `Shared.new_atomic<T>` | Release with `release_atomic` / `try_unwrap_atomic` |
| Signal without payload | `Channel<T>` or `WaitFlag` | `WaitFlag.wait_timeout` returns `bool` |

Moving a non-copy or linear outer local into a `fork` fails with `worker_violation`. Foreign calls from workers require a `shareable extern service`. See [ownership and borrowing](ownership-borrowing.html) and [linear types](linear-types-box-shared.html).

:::note No unsafe code required
`Channel`, `Mutex`, `Atomic`, and `Shared` seal their internal addresses so user code cannot forge handles or point locks at arbitrary memory.
:::

:::exercise Pick the coordination tool

Choose the simplest safe tool for each case and sketch the key call:

1. A parser task produces lines and a writer task appends them to a file; the parser may be faster.
2. Two tasks inside one `scope` append to the same `Vec<u64>`.
3. A worker pool increments a shared request counter that outlives its creating scope.

:::answer Show the choices

1. Bounded `Channel<str>` or `Channel<Vec<u8>>`: parser sends and closes its `Sink`; writer receives until closed; scope joins after draining.
2. `Mutex<Vec<u64>>`: `m.with(|mut v: Vec<u64>| -> () { v.push(x) })` in each fork, join both, then `Mutex.into_inner<Vec<u64>>(move m)`.
3. `Shared.new_atomic<u64>(0u64)`: `Shared.with(|c: std.sync.Atomic<u64>| -> u64 { c.fetch_add(1u64, std.sync.Ordering.AcqRel) })`, released with `release_atomic` or `try_unwrap_atomic`.
:::
:::

## What comes next

Continue with [Pools and deterministic scheduling](pools-deterministic-scheduling.html), or review [Tasks and structured scopes](tasks-structured-scopes.html) and [Racing, cancellation, and timeouts](racing-cancellation-timeouts.html).
