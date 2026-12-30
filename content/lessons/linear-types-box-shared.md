A `linear` type must be consumed exactly once instead of being dropped automatically, preventing silent leaks of handles and locks. `Box<T>` gives unique heap ownership for recursion, while `Shared<T>`, `Channel<T>`, and `Sink<T>` are linear atomic reference-counted handles for sharing across scopes or tasks.

## Linear values are consumed once

```blood
pub linear struct Token { pub id: u64 }

pub fn open(id: u64) -> Token { Token { id } }

pub fn close(move t: Token) -> u64 {
    let Token { id } = move t
    id
}

let t = open(7)
let id = close(move t)                     // 7; omitting `move` is convention_mismatch
```

```blood
let unused = open(1)                       // linear_not_consumed
let _ = open(1)                            // still linear_not_consumed
```

- Linear types have no `Copy` and no `Clone`. Leaving one unused is `linear_not_consumed`; copying one is `linear_copy`.
- Construction and destructuring are sealed to the home package and exact namespace (`privacy_violation` elsewhere, even with `pub` fields).
- Skipping a linear field with `..` reports `linear_not_consumed`.
- For `Option<linear T>`, write `if move x is .Some(v)` (or `match move x` when nested).
- Pair creation with `defer close(move t)` to consume on every structured exit; `errdefer` covers only failing exits.

## Discard, ?Discard, and linear vectors

`std.Discard` is the structural marker allowing a scope to drop a value (true for everything except `linear` types and types holding one).

- `fn`, `trait`, `impl`: plain `<T>` implies `Discard` (passing linear fails `type_argument`). Use `<T: ?Discard>` to accept linear values and consume or return them.
- `struct`, `enum`, `type`: plain `<T>` allows linear arguments; `?Discard` is rejected (`type_argument`).
- `fails { E }` requires `E: Discard` (`invalid_error_type` otherwise).

```blood
let v = Vec.new_linear<Token>()
v.push_linear(open(1))
v.push_linear(open(2))
let n = v.len_linear()                     // 2

let total: u64 = 0
Vec.drain_with<Token>(move v) { move t => total = total + close(move t) }  // 3
```

| Call | Bound | Behavior |
|---|---|---|
| `Vec.new_linear<T>()` | `T: ?Discard` | Empty vector for possibly linear items (`Vec.new<T>()` works too). |
| `v.len_linear()`, `v.is_empty_linear()` | `T: ?Discard` | Size checks without `Discard`. |
| `v.push_linear(move x)` | `T: ?Discard` | Appends item. |
| `v.pop_linear()` | `T: ?Discard` | Removes last item; fails `std.NotFound`. |
| `v.view_linear()` | `T: ?Discard` | Read-only `[T]` slice. |
| `Vec.into_empty(move v)` | `T: ?Discard` | Frees empty vec, or returns `.Err(v)`. |
| `Vec.drain_with(move v) { move x => ... }` | `T: ?Discard` | Consumes vec and moves each item to the callback. |

- `Vec.clear`, `truncate`, `sort`, and `retain` require `Discard`. `std.mem.{replace, take, swap}` and `Box` accept `?Discard`.

## Box for recursion and unique ownership

A struct cannot contain itself inline (`unsupported_type`). `Box<T>` stores one value on the heap (8 bytes on 64-bit; `Option<Box<T>>` uses a null niche).

```blood
let b: Box<u64> = Box.new(7)
let v = b.view()                           // 7
let out = b.take()                         // 7; b.is_empty() is true
b.set(8)
let final_val = std.Box.into_inner(move b) // 8
```

- `b.view()` -> `view T`; `b.view_of()` / `b.view_of_mut()` -> 1-element `[T]`.
- `b.get()` clones the value (`T: std.Clone`); `.clone()` deep-copies the allocation.
- `b.take()` / `b.set(move v)` empty and refill the slot. `into_inner()` traps `bounds_check` if empty on a `Discard` box.
- `Box` accepts `?Discard` payloads; linear boxes are always populated.

```blood
pub enum Expr {
    Num(i64),
    Neg(Box<Expr>),
    Add(Box<Expr>, Box<Expr>),
}

pub fn eval(move e: Expr) -> i64 {
    match move e {
        .Num(n) => n,
        .Neg(inner) => -eval(inner.take()),
        .Add(a, b) => eval(a.take()) + eval(b.take()),
    }
}
// eval(Expr.Add(Box.new(.Num(2)), Box.new(.Neg(Box.new(.Num(5)))))) == -3
```

:::trap Box does not bypass linear rules
`Box<Fd>` left unused at scope exit is still `linear_not_consumed`. Use `Box` for recursion and unique ownership, not to skip cleanup.
:::

## Shared: atomic reference counting

`Shared<T>` is a linear handle over an atomic refcounted block (`T: std.Portable + std.Shareable`; `Shared.new` also accepts `?Discard`).

```blood
let base = Shared.new<u64>(21)
let copy = base.share()                    // base.strong_count() == 2
let doubled = copy.with(|v: u64| -> u64 { v * 2 })  // 42
Shared.release(move copy)
let got = match Shared.try_unwrap<u64>(move base) {
    .Ok(v) => v,                           // 21
    .Err(back) => { Shared.release<u64>(move back); 0 },
}
```

For mutable shared state, use `Shared<Mutex<T>>`:

```blood
let hits = Shared.new_mutex<u64>(0)
defer Shared.release_mutex(move hits)

hits.with_mutex { mut n => n += 1 }
hits.with_mutex { mut n => n += 2 }
let total = hits.with_mutex { mut n => n } // 3
```

- `try_with_mutex` returns `.None` if locked. `try_unwrap_mutex` returns `.Ok(v)` when unique or `.Err(handle)` (traps if locked/poisoned).
- For linear payloads, release with `release_with` or `release_mutex_with`.
- `Shared.new_atomic<T>(init)` wraps an `Atomic<T>`, released with `Shared.release_atomic`.
- Borrowed handles can mint an owned handle inside a helper or `fork`:

```blood
fn bump(sh: std.sync.Shared<std.sync.Mutex<u64>>) {
    let own = sh.share()
    defer std.sync.Shared.release_mutex(move own)
    std.sync.Shared.with_mutex(own) { mut n => n += 1 }
}
```

## Channels, Sink, and choosing ownership

`std.sync.Channel<T>` is a linear MPMC FIFO channel (`T: ?Discard + std.Portable`). `Channel.new(cap)` (`0` = unbounded) or `Channel.unbounded<T>()`.

```blood
let ch = std.sync.Channel.new<u64>(3)
let sink = ch.sink()
ch.try_send(10)                            // .Ok(())
ch.try_send(20)
ch.try_send(30)
ch.try_send(40)                            // .Err(SendError.Full { item: 40 })
let first = ch.recv() ?? 0                 // 10; fails ChannelClosed when closed & empty
sink.close()
std.sync.Sink.release(move sink)
std.sync.Channel.release(move ch)          // required; else linear_not_consumed
```

- `ch.send(move item)` waits; returns `.Err(SendError.Closed { item })` if closed or cancelled.
- `ch.try_recv()` returns `.Ok(item)`, `.Err(.Empty)`, or `.Err(.Closed)`; `recv_timeout(ns)` bounds waiting.
- `ch.with_receiver { rx => ... }` provides a temporary `Receiver` (`rx.share()` clones it; `Receiver.release(move rx)` frees it).
- For linear items, finish with `Channel.close_drain(move ch) { move item => ... }` or `Channel.into_vec(move ch)`.

| Need | Use |
|---|---|
| Single owner in a scope | Plain `str`, `Vec`, struct, or `Box` |
| Recursive data | `Box<T>` (one child) or `Vec<T>` (many) |
| State shared across `fork` tasks | `Shared<T>`, `Shared<Mutex<T>>`, or `Shared<Atomic<T>>` |
| Producer-to-consumer queue | `Channel<T>` with `Sink<T>` and `Receiver<T>` |
| Resource requiring explicit release | `linear` wrapper with `defer` consuming call |

:::trap Forgetting to release a linear handle
`Shared<T>`, `Channel<T>`, `Sink<T>`, `Receiver<T>`, `std.os.Fd`, `DirFd`, and `Task<T, E>` are all linear. Put `defer <Type>.release...(move handle)` right after creation so every structured exit releases it.
:::

:::exercise Consume a linear token pipeline
Write `sum_tokens(n: u64) -> u64` creating tokens `1..=n` with `open(id)`, pushing into `Vec.new_linear<Token>()`, and summing `close(move t)` via `Vec.drain_with`. Test `sum_tokens(4) == 10` and explain why `Vec.clear()` cannot replace `drain_with`.

:::answer Show solution
```blood
pub linear struct Token { pub id: u64 }

pub fn open(id: u64) -> Token { Token { id } }

pub fn close(move t: Token) -> u64 {
    let Token { id } = move t
    id
}

pub fn sum_tokens(n: u64) -> u64 {
    let v = Vec.new_linear<Token>()
    for i in 1..=n { v.push_linear(open(i)) }
    let total: u64 = 0
    Vec.drain_with<Token>(move v) { move t => total = total + close(move t) }
    total
}

test "sums every consumed token" {
    assert sum_tokens(4) == 10
    assert sum_tokens(1) == 1
}
```

`Vec.clear()` requires `T: std.Discard` and cannot drop linear `Token` values. `drain_with` consumes the vector and moves each token to the callback so every path consumes it once.
:::
:::

## What comes next

Next: [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html). Concurrency lessons: [Tasks and structured scopes](tasks-structured-scopes.html) and [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html).
