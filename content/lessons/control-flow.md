In Blood, `if`, `match`, `for`, and `loop` are expressions that can return values.

## `if` / `else` and `is` patterns

```blood
let status = if score >= 50 { "pass" } else { "fail" }

if port is .Some(p) && p > 0 {
    // use p
}

let writes = mode is .Write | .Append   // | matches alternatives
```

- `if` without `else` evaluates to `()`. Both branches must have the same type.
- There is no ternary operator and no `elif` (use `else if`).
- Keep `is` on the left of `&&` so bindings stay in scope. With `??`, add parentheses: `(value ?? .None) is .Some(_)`.
- `if mut name is pattern` is not supported; bind a local or use `match`.
- Use `==` for value equality; `is` is for patterns.

## `match`

```blood
let label = match status_code {
    200 => "ok",
    404 => "not found",
    c if c >= 500 => "server error",
    _ => "other",
}
```

- Arms run top to bottom and must cover every case (`non_exhaustive_match` if a case is missing, `unreachable_match_arm` if shadowed).
- Guards (`if cond`) must be pure and read-only (`invalid_pattern_guard` for mutation, moves, `defer`, `fail`, or `needs` calls).
- `match` also works on `str` literals with `|` (`"run" | "start" => true`) and tuples (`match (a, b) { (.Some(x), .Some(y)) => x + y, _ => 0 }`).

See [Enums and pattern matching](enums-pattern-matching.html) for the full pattern grammar.

## `for` loops

```blood
for i in 0..5 { }       // 0, 1, 2, 3, 4
for i in 1u64..=3u64 { } // 1, 2, 3

for (k, v) in map.entries() { }   // destructure elements
for Point { x, y } in points { }
```

| Form | What it does |
| --- | --- |
| `for x in xs` | Read-only borrow of each element |
| `for x in mut xs` | Exclusive borrow; mutate fields or reassign `x` (cannot modify `xs` itself: `aliased_loop_source`) |
| `for x in move xs` | Consumes a `Vec`; `xs` is gone after the loop |

Collection cursors and views:

| Collection | `for` source |
| --- | --- |
| `str` | `text.chars()` (Unicode scalars) |
| `Map` | `map.entries()` (clones `(k, v)`), `map.keys_view()`, `map.values_view()` |
| `Set` | `set.items_view()` (borrowed) |
| `std.bytes.Bytes` | `bytes.view_of()` (borrowed byte slice) |

To make a custom cursor, implement `std.Iter<T>` with one method:

```blood
impl std.Iter<u64> for Countdown {
    fn next(mut s: Self) -> Option<u64> {
        if s.next >= s.end { return .None }
        let v = s.next
        s.next += 1
        .Some(v)
    }
}
```

## `loop` and `while`

A stateful `loop` declares its state in the header, updates it with `continue(...)`, and exits with `break value`.

```blood
fn sum_to(n: u64) -> u64 {
    loop (i: u64 = 0, acc: u64 = 0) {
        if i > n { break acc } else { continue(i + 1, acc + i) }
    }
}
```

`while` re-checks a boolean or `is` pattern before each iteration (there is no `do ... while`):

```blood
while i < items.len() {
    if items[i] == 0 { return }   // bare return yields ()
    i += 1
}

while next_item(mut queue) is .Some(item) {
    // process item
}
```

:::trap Stateful loop rules
Every branch in a stateful `loop` must end in `continue`, `break`, or `return` (`loop_fallthrough` otherwise), and `continue(...)` must pass every state variable in order (`loop_arity_mismatch`). For a loop that returns nothing, `while cond { ... }` or `while true { ... break }` is simpler.
:::

## `for ... else` and `let ... else`

`for ... else` runs the `else` block only if the loop finishes without hitting `break`:

```blood
fn index_of(xs: [u64], target: u64) -> Option<u64> {
    for i in 0..xs.len() {
        if xs[i] == target { break .Some(i) }
    } else {
        .None
    }
}
```

`let ... else` unwraps a refutable pattern or diverges (`return`, `break`, `continue`, or `fail`):

```blood
fn port_or_default(port: Option<u64>) -> u64 {
    let .Some(p) = port else { return 8080 }
    p
}
```

- A `for` that breaks with a value requires an `else` block (`for_break_value_without_else`).
- A refutable `let` without `else` fails with `refutable_let`; an `else` that does not diverge fails with `let_else_falls_through`.
- Leading-dot (`.Some(v)`), bare (`Some(v)`), and qualified (`Option.Some(v)`) patterns all work in `let ... else`.

:::exercise Search with for ... else
Write `fn first_even(xs: [u64]) -> Option<u64>` using `for ... else`, and test both a hit and a miss.

:::answer Show the code
```blood
fn first_even(xs: [u64]) -> Option<u64> {
    for i in 0..xs.len() {
        if xs[i] % 2 == 0 { break .Some(xs[i]) }
    } else {
        .None
    }
}

test "first_even" {
    assert first_even([3, 5, 8]) == .Some(8)
    assert first_even([3, 5]) == .None
}
```
:::
:::

## What comes next

Continue with [Functions, methods, and closures](functions-methods-closures.html), [Structs, defaults, and update syntax](structs-defaults-update.html), or [Enums and pattern matching](enums-pattern-matching.html). See the [command-line capstone](capstone-cli.html) for control flow in a full program.
