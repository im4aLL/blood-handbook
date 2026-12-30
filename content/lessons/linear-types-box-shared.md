Most Blood types are affine: the scope drops them automatically at the end of their life. A `linear` type is different. It must be consumed exactly once, by an explicit call that takes it, so a file descriptor, a lock, a task handle, or a reference-counted handle cannot leak silently. `Box<T>` gives one recursive value a stable 8-byte address, and `Shared<T>`, `Channel<T>`, and `Sink<T>` are linear handles over atomic reference counts for values that must cross scopes or tasks.

This lesson covers how consumption works, what `Discard` and `?Discard` mean in generic code, the linear `Vec` verbs, `Box` for recursion and unique ownership, the `Shared` and `Mutex` APIs, and how to choose between plain ownership and shared handles.

## Linear values are consumed exactly once

Declare a linear type with `linear` on the definition: `linear struct Token { id: u64 }` or `linear enum Mode { ... }`. A linear type:

- has no `Copy` and is not `Clone`;
- cannot be dropped by a scope: leaving one unused at function exit is `linear_not_consumed`, and copying one is `linear_copy`;
- must be consumed by a function that takes it with `move`, by destructuring it in its home namespace, or by returning it to the caller.

Construction and destructuring of a `linear struct` or `linear enum` are sealed to its home package and exact stored namespace. Code elsewhere cannot build `Token { id }` or destructure `let Token { id } = ...` even when the fields are `pub`; it gets `privacy_violation` and must call a public constructor or consuming operation instead. That keeps every linear value flowing through the owner's API.

```blood title="src/token.blood"
namespace app

pub linear struct Token { pub id: u64 }

pub fn open(id: u64) -> Token { Token { id } }

pub fn close(move t: Token) -> u64 {
    let Token { id } = move t
    id
}

test "consume a linear value once" {
    let t = open(7)
    assert close(move t) == 7
}
```

This test would fail to compile:

```blood
test "linear values cannot be dropped" {
    let t = open(1)   // linear_not_consumed: t is never consumed
}
```

`close` takes `move t: Token`; calling it with an existing local writes `close(move t)`. Omitting `move` on the local gives `convention_mismatch` ("the callee keeps this argument: write `move` on it, or `.clone()` it"), and `Token` has no `.clone()`. `let _ = open(1)` also leaves the token unconsumed, and a pattern that skips a linear field with `..` reports `linear_not_consumed`.

Linear values compose through wrappers, so `Option<linear T>` needs a little care. `if x is .Some(v)` borrows the local `x` unless you write `if move x is .Some(v)`, and `let .Some(v) = x else { return }` consumes an owned local or a fresh temporary. A nested linear payload such as `Option<Option<Fd>>` needs `match move x` to consume both layers. In `defer` and `errdefer`, a cleanup that consumes a linear value works on structured exits: `defer close(move t)` runs when the scope leaves, normal or failing, while `errdefer close(move t)` runs only on a failing exit, so a value consumed only by `errdefer` still needs a normal-exit consumption. Structuring cleanup with `defer` is the normal way to release linear handles.

## Discard, ?Discard, and linear vectors

`std.Discard` is the structural permission for a scope to drop a value. Every type satisfies `Discard` except a `linear` type and any type that holds one. You never implement `Discard`; it is decided from the type's parts.

Generic bounds decide whether a function may accept a linear argument:

- On `fn`, `trait`, and `impl` headers, plain `<T>` carries an implicit `Discard` bound. Passing a linear type to `fn f<T>(x: T)` fails with `type_argument`.
- `<T: ?Discard>` relaxes the bound so linear values are accepted, and the body must then consume or return each `T`. Write `fn pass<T: ?Discard>(move x: T) -> T { x }` to relay a possibly linear value; dropping it inside the body is `linear_not_consumed`.
- On `struct`, `enum`, and `type` headers, plain `<T>` imposes no `Discard` bound and allows linear arguments, `<T: Discard>` opts into the bound, and `?Discard` is rejected there (`type_argument`). Never pair `?Discard` with `Discard`, `Clone`, or `Copy`.
- A failure type in `fails { E }` must satisfy `Discard`, or the signature is refused with `invalid_error_type`.

The standard containers spell the relaxed bound on the methods that need it. `Vec.new_linear<T>()` is the named linear-vector constructor, with matching operations:

| Call | Signature focus | Meaning |
|---|---|---|
| `Vec.new_linear<T>()` | `T: ?Discard` | Empty vector that may hold linear items. `Vec.new<T>()` accepts them too. |
| `v.len_linear()` / `v.is_empty_linear()` | `T: ?Discard` | Length and emptiness without requiring `Discard`. |
| `v.push_linear(move x)` | `T: ?Discard` | Append a possibly linear item. |
| `v.pop_linear()` | `T: ?Discard`, fails `NotFound` | Remove and return the last item. |
| `v.view_linear()` | `T: ?Discard` | Read-only `[T]` slice of the items. |
| `Vec.into_empty(move v)` | `T: ?Discard` | Consume an empty vector and free its buffer, or return `.Err(v)` with items inside. |
| `Vec.drain_with(move v) { move x => ... }` | `T: ?Discard` | Consume the vector and pass every item by `move` to the callback. |

`Vec.clear`, `Vec.truncate`, `Vec.sort`, and `Vec.retain` use plain `<T>` and therefore require `Discard`; they cannot drop linear items. To empty a vector of linear values, pop each item in a loop, use `Vec.drain_with`, or use `Vec.into_empty` when it is already empty. `std.mem.replace`, `std.mem.take`, and `std.mem.swap` accept `?Discard` so they also work on linear slots, and `Box` methods do the same.

```blood title="src/linear_vec.blood"
namespace app

pub linear struct Token { pub id: u64 }

pub fn open(id: u64) -> Token { Token { id } }

pub fn close(move t: Token) -> u64 {
    let Token { id } = move t
    id
}

test "a linear vector consumes every item once" {
    let v = Vec.new_linear<Token>()
    v.push_linear(open(1))
    v.push_linear(open(2))
    assert v.len_linear() == 2
    assert v.view_linear().len() == 2

    let total: u64 = 0
    Vec.drain_with<Token>(move v) { move t => total = total + close(move t) }
    assert total == 3
}

test "pop_linear removes one item and leaves a linear vector" {
    let v = Vec.new_linear<Token>()
    v.push_linear(open(7))
    let discarded: u64 = 0
    let first = v.pop_linear() catch {
        std.NotFound { .. } => {
            Vec.drain_with<Token>(move v) { move t => discarded = discarded + close(move t) }
            return
        },
    }
    assert close(move first) == 7
    Vec.drain_with<Token>(move v) { move t => discarded = discarded + close(move t) }
    assert discarded == 0
}
```

`drain_with` consumes the vector and hands each item to the callback by `move`; the callback must consume or return the item, which `close(move t)` does. `pop_linear` returns the item or fails with `std.NotFound`, and the item is consumed with `close(move first)`. The compiler checks the count on every path, including branches, catch blocks, and loop exits.

## Box for recursion and unique ownership

A struct cannot contain itself inline (`unsupported_type`). Break the cycle with storage: `Vec<T>` for a list of children, or `Box<T>` for one owned child. `Box<T>` holds one value on the heap behind a single handle. On 64-bit native targets it is 8 bytes (4 on 32-bit), `Option<Box<T>>` is the same size through a null niche, and there is no reference count, sharing, or copy-on-write. Moving the box transfers the sole owner; `.clone()` deep-copies the boxed value into a fresh allocation.

```blood title="src/box_ops.blood"
namespace app

test "box moves and refills one slot" {
    let b: Box<u64> = Box.new(7)
    assert b.view() == 7
    assert b.view_of().len() == 1
    let out = b.take()
    assert out == 7
    assert b.is_empty()
    b.set(8)
    assert std.Box.into_inner(move b) == 8
}

test "views and mutation through a box" {
    let b: Box<u64> = Box.new(1)
    let m: [u64] = b.view_of_mut()
    m[0] = 55
    assert b.view() == 55
    let copied: u64 = b.get()
    assert copied == 55
}
```

The `Box` operations are small and explicit:

- `Box.new(move value)` allocates one slot and moves `value` into it.
- `b.view()` returns `view T` and `b.view_of()` returns a one-element `[T]` (or an empty slice after `take`); `b.view_of_mut()` gives a mutable one-element slice.
- `b.get()` returns an owned clone of the value (`T: std.Clone`), leaving the box populated.
- `b.take()` moves the value out, leaving the box empty, and `b.set(move value)` puts a new value back into that same slot.
- `b.into_inner()` consumes the box and returns the value. For linear payloads the box is always populated; after `take` on a `Discard` box, `into_inner` traps `bounds_check`.

`Box` verbs are spelled with `?Discard`, so a box can hold a linear value. `Box.new` and `Box.into_inner` accept `?Discard` payloads, and `Box<LinToken>` has the same 8-byte handle as `Box<u64>`. There is no `Clone` for a linear payload, so moving the box is the only way to pass it on.

Recursion is the main reason to reach for `Box`. Enum recursion through `Box` avoids the deep-clone trap of `match move` on an implicitly recursive enum (where extracted owning tails are deep-cloned, turning repeated pops into quadratic work). With an explicit boxed child, `match move` moves the box handle and `.take()` moves the child out with no copy:

```blood title="src/expr.blood"
namespace app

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

test "boxed recursion evaluates without cloning tails" {
    let e = Expr.Add(Box.new(Expr.Num(2)), Box.new(Expr.Neg(Box.new(Expr.Num(5)))))
    assert eval(move e) == -3
}
```

:::trap Do not reach for Box to fix a linear drop
`Box<T>` is unique ownership, not a way to bypass linear rules. Putting a linear value in a `Box` still requires consuming the value through `into_inner()`, `.take()`, or a consuming function; a `Box<Fd>` left unused at scope exit is still `linear_not_consumed`. Use `Box` for recursion and stable one-value ownership, and use consuming functions for release.
:::

## Shared: atomic reference counting

`Shared<T>` is Blood's explicit opt-in to reference counting. It is a `linear` handle over a heap block `{ count, padding, T }`: not `Copy`, not `Discard`, and never cloned implicitly. Sharing happens through `.share()`, and the handle must be released with `Shared.release`, `Shared.release_mutex`, or `Shared.release_with` (or unwrapped with `try_unwrap` / `try_unwrap_mutex`). The payload must be `std.Portable + std.Shareable`; `Shared.new<T>` also accepts `?Discard` so linear payloads work when released with `release_with`.

The immutable-payload API is:

```blood
let base = Shared.new<u64>(21)
let copy = base.share()
assert base.strong_count() == 2
assert copy.with(|v: u64| -> u64 { v * 2 }) == 42
Shared.release(move copy)
let got = match Shared.try_unwrap<u64>(move base) {
    .Ok(v) => v,
    .Err(back) => { Shared.release<u64>(move back); 0 },
}
assert got == 21
```

`Shared.with(s, f)` borrows the payload in place and runs `f` without copying it; `f` takes `T` by view and any attempt to keep a view of `T` past the call is rejected. `try_unwrap(move s)` returns `.Err(handle)` with ownership intact when another handle still exists. `Shared.new_atomic<T>(init)` wraps an `Atomic<T>` for a lock-free shared counter, released with `Shared.release_atomic`.

Mutable shared state uses the mutex specialization, `Shared<Mutex<T>>`. `Shared.new_mutex(move value)` allocates the box with an inline linear mutex; `Shared.with_mutex(handle, |mut v| -> R)` borrows the handle (`view Shared<Mutex<T>>`), locks, writes the value back, and unlocks on every exit, forwarding failures. A dot call writes `hits.with_mutex { mut n => ... }`. The handle remains yours, so the usual pattern is `defer Shared.release_mutex(move hits)`.

```blood title="src/shared_counts.blood"
namespace app

test "shared mutex counts across handles" {
    let hits = Shared.new_mutex<u64>(0)
    defer Shared.release_mutex(move hits)

    hits.with_mutex { mut n => n += 1 }
    hits.with_mutex { mut n => n += 2 }
    let total = hits.with_mutex { mut n => n }
    assert total == 3

    let extra = hits.share()
    assert extra.strong_count() == 2
    Shared.release_mutex(move extra)
    assert hits.strong_count() == 1
}

test "shared mutex unwraps when uniquely owned" {
    let hits = Shared.new_mutex<u64>(4)
    match Shared.try_unwrap_mutex<u64>(move hits) {
        .Ok(value) => assert value == 4,
        .Err(back) => Shared.release_mutex<u64>(move back),
    }
}
```

`try_with_mutex` is the non-blocking variant: it returns `.None` immediately when the lock is held and otherwise runs the closure under the same write-back and unlock guarantee. `try_unwrap_mutex(move s)` returns `.Ok(value)` when the handle is unique and `.Err(handle)` when other handles remain; it traps if the mutex is locked or poisoned. `release_mutex(move s)` requires a discardable `T`; when the payload is linear, use `release_mutex_with(move s) { move value => ... }` so the last release disposes of it, or `release_with` for a non-mutex linear payload.

`Shared` is linear because sharing must be visible. Every handle has a release point, `.share()` makes a new owned handle, and a borrowed handle can mint one inside a helper or a `fork`:

```blood
fn bump(sh: std.sync.Shared<std.sync.Mutex<u64>>) {
    let own = sh.share()
    defer std.sync.Shared.release_mutex(move own)
    std.sync.Shared.with_mutex(own) { mut n => n += 1 }
}
```

A `fork { ... }` can borrow `sh` and call `bump(sh)`; `bump`'s `sh` parameter is a read borrow, and `sh.share()` inside it creates the owned handle that keeps the allocation alive for the duration of the work. `defer` releases it when the helper returns. This is the pattern to use when work in a structured scope needs shared state. `Shared` requires `needs { std.tasks.Tasks }` only through the task code that uses it; plain `Shared.new`, `share`, `with`, and `release` need no service.

## Channels, Sink, and choosing ownership

`std.sync.Channel<T>` is a linear MPMC FIFO channel that also accepts linear items (`T: ?Discard + std.Portable`). `Channel.new(cap)` creates a bounded channel (`cap == 0` is unbounded); `Channel.unbounded<T>()` is the named unbounded constructor. The channel, every `Sink<T>` producer handle, and every `Receiver<T>` consumer handle own one atomic reference to the same queue block, so moving or releasing a handle never leaves another handle pointing at dead memory.

- `ch.sink()` mints a producer handle; `Sink.share(s)` mints another producer; `Sink.close(s)` closes the producing side; `Sink.release(move s)` drops one handle.
- `ch.send(move item)` waits for room and queues the item, returning `.Ok(())` or `.Err(SendError.Closed { item })` when the channel is closed or the calling task is cancelled while waiting; `ch.try_send(move item)` returns immediately with `.Full { item }` or `.Closed { item }` when it cannot queue.
- `ch.recv()` waits for an item and fails `ChannelClosed` once the channel is empty and closed; `ch.try_recv()` returns `.Ok(item)`, `.Err(.Empty)`, or `.Err(.Closed)`; `ch.recv_timeout(ns)` bounds the wait.
- `ch.with_receiver { rx => ... }` runs a body with a temporary `Receiver` and releases it afterwards; `rx.share()` inside the body mints more consumers. `Receiver.release(move rx)` releases a consumer.
- `ch.close()` closes the channel while keeping the handle (waking waiters); `Sink.close(s)` closes producers. To finish with the channel, use `Channel.release(move ch)` for discardable `T`, or `Channel.close_drain(move ch) { move item => ... }` / `Channel.into_vec(move ch)` when items are linear.

```blood title="src/channel.blood"
namespace app

test "channel passes items and closes cleanly" {
    let ch = std.sync.Channel.new<u64>(3)
    let sink = ch.sink()
    assert ch.try_send(10).is_ok()
    assert ch.try_send(20).is_ok()
    assert ch.try_send(30).is_ok()
    assert ch.try_send(40).is_err()
    assert (ch.recv() ?? 0) == 10
    assert ch.send(40).is_ok()

    sink.close()
    assert ch.send(50).is_err()
    assert (ch.recv() ?? 0) == 20

    std.sync.Sink.release(move sink)
    std.sync.Channel.release(move ch)
}
```

`ch.try_send(10)` takes the literal by value; for an existing local write `ch.send(move item)`. `ch.recv() ?? 0` turns the `ChannelClosed` failure into `0` for the test; in production code, catch `ChannelClosed` or propagate it. The channel is linear, so the final `Channel.release(move ch)` is not optional: forgetting it is `linear_not_consumed`. For a linear item type such as `std.os.Fd`, `Channel.close_drain(move ch) { move fd => ... }` consumes every queued item on the way out.

Choosing between plain ownership, Box, Shared, and a channel comes down to one question: who keeps the value alive?

| Need | Use |
|---|---|
| One owner inside a scope, passed by borrow or moved once | Plain `str`, `Vec`, struct, or `Box`; no reference counting |
| Recursive data | `Box<T>` for one child, `Vec<T>` for many; explicit `Box` plus `.take()` avoids deep-cloning recursive tails |
| A value shared across `fork` tasks or held in a long-lived service | `Shared<T>` for immutable payloads, `Shared<Mutex<T>>` for mutable state, `Shared<Atomic<T>>` for counters and flags |
| Handing items from producers to consumers | `Channel<T>` plus `Sink<T>` and `Receiver<T>` handles |
| A resource that must be released at a known point | A `linear` wrapper with consuming close or release functions; store it in `Box` or a linear `Vec` when it must be owned in a container |

`Shared` is the exception, not the default. It adds an atomic count, an allocation, and a release point to remember; plain ownership gives you the same moves and borrows with no atomics and automatic cleanup. Reach for `Shared` only when a lexical scope is not enough, and prefer `Channel` when tasks are exchanging items instead of locking shared state. The concurrency part develops `scope`, `fork`, and task pools in [Tasks and structured scopes](tasks-structured-scopes.html) and [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html).

:::trap Forgetting to release a linear handle
`Shared<T>`, `Channel<T>`, `Sink<T>`, `Receiver<T>`, `std.os.Fd`, `DirFd`, and `Task<T, E>` are all linear. A scope exit that leaves one unconsumed is `linear_not_consumed`, and a trap is not a release. Put `defer Shared.release_mutex(move handle)` (or the matching `release`, `Sink.release`, `Channel.release`) right after you create the handle, so every structured exit releases it exactly once.
:::

:::exercise Consume a linear token pipeline
Build a function `sum_tokens(n: u64) -> u64` that creates `n` linear tokens with ids `1..=n` using `open(id)`, stores them in a `Vec.new_linear<Token>()` with `push_linear`, then drains the vector with `Vec.drain_with` and sums what `close(move t)` returns. Add a test that checks `sum_tokens(4) == 10`. Explain why `Vec.clear()` cannot replace `drain_with` here.

:::answer Show solution
```blood
namespace app

pub linear struct Token { pub id: u64 }

pub fn open(id: u64) -> Token { Token { id } }

pub fn close(move t: Token) -> u64 {
    let Token { id } = move t
    id
}

pub fn sum_tokens(n: u64) -> u64 {
    let v = Vec.new_linear<Token>()
    for i in 1..=n {
        v.push_linear(open(i))
    }
    let total: u64 = 0
    Vec.drain_with<Token>(move v) { move t => total = total + close(move t) }
    total
}

test "sums every consumed token" {
    assert sum_tokens(4) == 10
    assert sum_tokens(1) == 1
}
```

`v.push_linear(open(i))` moves a fresh token into the vector; `open` is a call result, so the `move` on the argument can be left out at the call. `Vec.drain_with` consumes the vector and passes each token by `move` to the closure, which calls `close(move t)`; every path consumes each token exactly once. `Vec.clear()` requires `T: std.Discard` (plain `<T>`), so it cannot be called on a `Vec<Token>` and would drop the tokens if it could; use `drain_with`, `pop_linear` in a loop, or `into_empty` for an already empty vector.
:::
:::

## What comes next

You now know how linear values are consumed, how `?Discard` lets generic code and linear vectors hold them, how `Box` breaks recursion without reference counting, and how `Shared`, `Channel`, and `Sink` add atomic reference counts only when a value must outlive its scope. [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html) continues with the byte-buffer side of the memory model, and the concurrency lessons build on `Shared` and channels in [Tasks and structured scopes](tasks-structured-scopes.html) and [Channels, Mutex, atomics, and Shared](channels-mutex-atomics-shared.html).
