Branches and loops decide what runs next, and in Blood they also produce values. An `if` or `match` used in expression position has a type and gives back a value; a `for` or `loop` can `break` with a value; and `let ... else` makes the common "unwrap or leave" path explicit. This lesson builds the everyday control-flow vocabulary: `if`/`else`, `if x is pattern`, `match` as an expression, `for` over ranges and collections, stateful `loop` blocks, `while`, and `for ... else`.

By the end you will be able to choose between `if`, `match`, `for`, `loop`, and `while` deliberately, walk every collection shape the standard library offers, edit elements in place with `for x in mut xs`, consume a `Vec` with `for x in move xs`, and write scans that return a value without sentinel flags.

## Branches: if, else, and is patterns

An `if` is an expression: `if cond { a } else { b }` has the type of `a` and `b`, which must match. Without `else`, the expression is `()`; `else if` chains without keywords like `elif`, and there is no ternary operator. Statements can still use `if` for their side effects, but the value form removes most temporary flags.

`if x is pattern` tests a pattern instead of a boolean and binds the pattern's payload in the true branch. `is` also accepts alternatives with `|`, so `k is .A | .B` is a compact membership test, and `if x is .Some(v) && v > 0` binds `v` for both the rest of the condition and the true branch. Keep `is` on the left of `&&`: in `!(x is .Some(v)) || rhs`, `v` is only bound in `rhs`. `is` binds tighter than `??`, so write `(value ?? .None) is .Some(_)`. `if mut name is pattern` is not supported; bind a local or use `match`.

Use `==` when you simply want value equality; `is` is for patterns: variants, literals, nested patterns, and alternatives. [Enums and pattern matching](enums-pattern-matching.html) catalogs the full pattern grammar.

```blood title="src/if_is.blood"
namespace flow_demo

@derive(Copy, Eq)
enum Kind { Read, Write, Exec }

fn sign(n: i64) -> str {
    if n > 0 {
        "positive"
    } else if n < 0 {
        "negative"
    } else {
        "zero"
    }
}

fn positive(o: Option<u64>) -> u64 {
    if o is .Some(v) && v > 0 { v } else { 0 }
}

fn touches_disk(k: Kind) -> bool {
    k is .Read | .Write
}

test "if as an expression and is patterns" {
    assert sign(3) == "positive"
    assert sign(-3) == "negative"
    assert sign(0) == "zero"
    assert positive(.Some(5)) == 5
    assert positive(.Some(0)) == 0
    assert positive(.None) == 0
    assert touches_disk(.Read) && touches_disk(.Write) && !touches_disk(.Exec)
}
```

## match as an expression

`match value { pattern => expression, ... }` evaluates to the first matching arm, so it can sit directly in a `let`, a tail position, or an argument. Arms are ordered top to bottom; separate them with commas or line breaks. Every case must be covered: enumerate every variant or add `_`. A missing case is `non_exhaustive_match`, and an arm an earlier arm already covers is `unreachable_match_arm`.

Guards attach a condition to a pattern: `.Mid if bonus > 5 => 10`. A guard must be pure and read-only. Assignment, mutation, a move, `defer`, `fail`, or a call to a function with `needs` inside a guard is refused with `invalid_pattern_guard`; move that work into the arm body. Guards are evaluated in arm order, so an earlier guarded arm can shadow a later unguarded arm for the same pattern.

`match` takes tuples; `is` does not. If you need to branch on two optional values, match the pair: `match (a, b) { (.Some(x), .Some(y)) => x + y, _ => 0 }`. `match` also works on `str` with literal arms and `|` alternatives, which makes small command or keyword dispatchers read well. The remaining pattern details (nested patterns, struct rest patterns, `Option` and `Result`) are in [Enums and pattern matching](enums-pattern-matching.html).

```blood title="src/match_basics.blood"
namespace match_demo

@derive(Copy, Eq)
enum Ticket {
    Open { priority: u64 }
    Closed
}

fn sla_hours(t: Ticket) -> u64 {
    match t {
        .Open { priority } if priority > 5 => 1,
        .Open { priority: _ } => 24,
        .Closed => 0,
    }
}

fn parity(n: i64) -> str {
    match n {
        0 => "zero",
        x if x % 2 == 0 => "even",
        _ => "odd",
    }
}

fn command(word: str) -> bool {
    match word {
        "run" | "start" => true,
        _ => false,
    }
}

test "match expression, guards, and exhaustiveness" {
    assert sla_hours(.Open { priority: 9 }) == 1
    assert sla_hours(.Open { priority: 2 }) == 24
    assert sla_hours(.Closed) == 0
    assert parity(0) == "zero"
    assert parity(-4) == "even"
    assert parity(7) == "odd"
    assert command("run") && command("start") && !command("stop")
}
```

## for over ranges and collections

A `for` loop walks contiguous sequences and iterates `std.Iter` cursors. The source can be a range (`0..n` or `1..=n`), an array `[T; N]`, a slice `[T]`, a `Vec<T>`, or any value whose type implements `std.Iter<T>`. A `for` may also destructure its element: `for (key, value) in map.entries()` and `for Point { x, y } in points` bind pattern variables on each iteration.

The ownership mode on the source decides what the loop may do:

- `for x in xs` borrows each element read-only. You can read `x` and call methods that do not mutate the collection.
- `for x in mut xs` takes an exclusive borrow of each element. You can mutate fields, call `mut` methods, or reassign the whole element (`x = x * 2`). Do not write to or reassign `xs` itself inside the loop (`aliased_loop_source`), and you cannot use `mut` when `xs` is a read parameter or a `view` (`cannot_mutate_immutable_borrow`).
- `for x in move xs` consumes a `Vec` and gives each item to the body; `xs` is gone after the loop. For an array or slice, use `for x in xs` and copy or clone items that need to outlive the iteration.

Many collections are not contiguous sequences and therefore do not work as a `for` source directly. Reach for the view or cursor they expose: `text.chars()` yields scalars, `map.entries()` yields cloned `(key, value)` pairs as a `Vec`, `map.keys_view()` yields a borrowed key slice, `map.values_view()` yields borrowed values, `set.items_view()` yields a borrowed element slice, and `bytes.view_of()` yields the byte slice. The `entries()` form clones because it builds an owned `Vec`; `keys_view()` and `items_view()` borrow and avoid those copies.

To make your own cursor, implement `std.Iter<T>` with one method: `fn next(mut s: Self) -> Option<T>`. Returning `.None` ends the loop. A temporary cursor passed straight to `for` is the common shape, just like `std.iter.range(0, 10)`.

```blood title="src/for_loops.blood"
namespace for_demo

test "ranges, arrays, and slices" {
    let n: u64 = 5
    let total: u64 = 0
    for i in 0..n { total += i }
    assert total == 10

    let inclusive: u64 = 0
    for i in 1u64..=3u64 { inclusive += i }
    assert inclusive == 6

    let arr: [u64; 3] = [1, 2, 3]
    let sum: u64 = 0
    for x in arr { sum += x }
    for x in arr[0..2] { sum += x }
    let v: Vec<u64> = [4, 5]
    for x in v { sum += x }
    assert sum == 18
}

test "mut and move loops" {
    let v: Vec<u64> = [1, 2, 3]
    for x in mut v {
        x = x * 2
    }
    assert v[0] == 2 && v[1] == 4 && v[2] == 6

    let total: u64 = 0
    for x in move v {
        total += x
    }
    assert total == 12
}
```

```blood title="src/for_collections.blood"
namespace collections_for_demo

test "for over text, Map, Set, and bytes" {
    let map: Map<str, u64> = Map.new()
    map.insert("a", 1)
    let set: std.Set<u64> = [2]
    let bytes = std.bytes.Bytes.new()
    bytes.push_str("z")
    let seen = ""
    for c in "hi ".chars() { seen.push_char(c) }
    for (key, value) in map.entries() { seen.push("$key$value ") }
    for key in map.keys_view() { seen.push("$key ") }
    for item in set.items_view() { seen.push("$item ") }
    for byte in bytes.view_of() { seen.push("$byte") }
    assert seen == "hi a1 a 2 122"
}
```

```blood title="src/custom_iter.blood"
namespace iter_demo

struct Countdown {
    next: u64
    end: u64
}

fn Countdown.new(next: u64, end: u64) -> Countdown {
    Countdown { next, end }
}

impl std.Iter<u64> for Countdown {
    fn next(mut s: Self) -> Option<u64> {
        if s.next >= s.end {
            .None
        } else {
            let v = s.next
            s.next += 1
            .Some(v)
        }
    }
}

test "a custom std.Iter cursor" {
    let total: u64 = 0
    for n in Countdown.new(1, 4) { total += n }
    assert total == 6
}
```

:::note Cursors and for loops
`for` fuses a `std.Iter` cursor step by step; it does not build an iterator chain or allocate an intermediate collection. For lazy pipelines over slices without custom structs, `std.iter.filter_map_fold` is available; for ordinary filtering, mapping, folding, and sorting, the `Vec` methods in [Collections: arrays, slices, Vec, Map, and Set](collections.html) are usually clearer.
:::

## loop, while, break, and return

A `loop` repeats until something exits it. When the loop carries state, declare the state names and types in the header: `loop (i: u64 = 0, acc: u64 = 0) { ... }`. Each turn sees the current values; `continue(i + 1, acc + i)` passes the next values, all of them, in order. Passing the wrong number is `loop_arity_mismatch`. `break value` ends the loop and becomes its value, so `let x = loop (...) { ... }` works.

Stateful loops have strict control flow: every branch must end in `continue`, `break`, or `return`. Falling through with unit is `loop_fallthrough`, and a loop that only continues with no `break` or `return` has no type (`infinite_loop_without_type`). Use `while true { ... }` when you want an unbounded loop that exits through `return` or `break` with no value. A bare `break` or `return` yields `()`; write `break ()` or `return ()` only when you want that explicit. `return` works anywhere inside `if`, `match`, `for`, and `while`, which is often clearer than threading a result through every layer.

`while cond { ... }` re-checks `cond` before each turn and yields `()`. The condition can also be a pattern test: `while step(left) is .Some(v) { ... }` runs the call each turn, binds `v` when it returns `.Some`, and stops on `.None`. Blood has no `do ... while`.

```blood title="src/loop_while.blood"
namespace loops_demo

fn sum_to(n: u64) -> u64 {
    loop (i: u64 = 0, acc: u64 = 0) {
        if i > n { break acc } else { continue(i + 1, acc + i) }
    }
}

fn first_even_while(xs: Vec<u64>) -> u64 {
    let i: u64 = 0
    while i < xs.len() {
        if xs[i] % 2 == 0 { return xs[i] }
        i += 1
    }
    0
}

fn step(n: u64) -> Option<u64> {
    if n > 0 { .Some(n - 1) } else { .None }
}

fn bump_until_zero(mut xs: Vec<u64>) {
    for x in mut xs {
        if x == 0 { return }
        x = x + 1
    }
}

test "loop state and while" {
    assert sum_to(4) == 10

    let xs: Vec<u64> = [3, 5, 7, 10]
    assert first_even_while(xs) == 10

    let left: u64 = 3
    let seen: u64 = 0
    while step(left) is .Some(v) {
        seen += 1
        left = v
    }
    assert seen == 3
}

test "bare return inside a loop yields unit" {
    let v: Vec<u64> = [1, 0, 5]
    bump_until_zero(mut v)
    assert v[0] == 2 && v[1] == 0 && v[2] == 5
}
```

:::trap Loop state must be complete
A stateful `loop` cannot fall out of the bottom with unit, and `continue(...)` must pass every state field in order. If you add a field to the header, update every `continue`. When a loop only needs to stop on a condition and return nothing, `while cond { ... }` or `while true { ... break }` is usually simpler than a stateful `loop`.
:::

## for else and let else

A `for` loop may carry an `else` block. The `else` runs when the loop finishes without executing `break`; a `break value` and the `else` body both produce the value of the whole `for` expression, so their types must match. A `for` that breaks with a value and has no `else` is refused with `for_break_value_without_else`. A bare `break` or a `return` inside the loop is still allowed and does not require `else`. This pattern turns a search into one expression: break on the hit, and let `else` supply the miss value.

`let pattern = value else { ... }` handles a refutable pattern when you want the rest of the function to assume it matched. The `else` block must diverge: end it with `return`, `break`, `continue`, or `fail`. Falling through it is `let_else_falls_through`; a refutable `let` with no `else` at all is `refutable_let`. Irrefutable patterns such as tuple and struct destructuring do not need `else`. In a `let ... else`, leading-dot patterns (`.Some(v)`), bare patterns (`Some(v)`), and qualified patterns (`Option.Some(v)`) all parse.

```blood title="src/for_let_else.blood"
namespace else_demo

fn index_of(xs: [u64], want: u64) -> Option<u64> {
    for i in 0..xs.len() {
        if xs[i] == want { break .Some(i) }
    } else {
        .None
    }
}

fn unwrap_or_zero(o: Option<u64>) -> u64 {
    let .Some(v) = o else { return 0 }
    v
}

test "for else and let else" {
    assert index_of([5, 7, 9], 7) == .Some(1)
    assert index_of([5, 7, 9], 4) == .None
    assert unwrap_or_zero(.Some(8)) == 8
    assert unwrap_or_zero(.None) == 0
}
```

:::tip Keep is tests small
Prefer `if x is .Some(v)` for a one-off check and `let .Some(v) = x else { ... }` when the match is expected. Reach for `match` when there are several enum variants, a guard, tuple or nested patterns, or a value to compute from every case. `while expr is .Some(v)` keeps scanning loops flat without a manual match.
:::

:::exercise Sum until zero
Write `fn sum_until_zero(xs: [u64]) -> u64` with a stateful `loop (i: u64 = 0, acc: u64 = 0)`: add `xs[i]` while `i < xs.len()` and stop at the first zero or at the end, breaking with `acc`. Then write `fn first_even(xs: [u64]) -> Option<u64>` using `for ... else` so a hit breaks with `.Some(xs[i])` and an exhausted scan yields `.None`. Test both functions.

:::answer Sum and search solution
```blood
namespace exercise_demo

fn sum_until_zero(xs: [u64]) -> u64 {
    loop (i: u64 = 0, acc: u64 = 0) {
        if i >= xs.len() || xs[i] == 0 {
            break acc
        } else {
            continue(i + 1, acc + xs[i])
        }
    }
}

fn first_even(xs: [u64]) -> Option<u64> {
    for i in 0..xs.len() {
        if xs[i] % 2 == 0 { break .Some(xs[i]) }
    } else {
        .None
    }
}

test "loop state and for else" {
    assert sum_until_zero([4, 6, 0, 9]) == 10
    assert first_even([3, 5, 8]) == .Some(8)
    assert first_even([3, 5]) == .None
}
```
:::
:::

## What comes next

You can now route control through branches and loops; next, package that logic into reusable functions with clear signatures, methods, and callbacks in [Functions, methods, and closures](functions-methods-closures.html). The data those functions operate on comes next in [Structs, defaults, and update syntax](structs-defaults-update.html), and the pattern side of `match` is expanded in [Enums and pattern matching](enums-pattern-matching.html). To combine control flow, parsing, and IO in a real program, see the [Capstone: Build a command-line app](capstone-cli.html) or browse [the capstones](../index.html#capstones).
