A Blood function signature declares its parameters, return type, services (`needs`), errors (`fails`), and optional contracts (`requires` / `ensures`).

## Signatures and returns

```blood
fn greet(name: str) -> str {
    "hello, $name"    // last expression is returned; no semicolons needed
}

fn write_line(path: str, line: str) -> () needs { std.sys.Fs } fails { std.sys.IoError } {
    std.sys.write_text(path, line)?
}
```

Signature order: return type (optional for `()`), then `needs { ... }`, then `fails { ... }`, then optional `requires` / `ensures`.

- Use `return value` for early exits; a bare `return` yields `()`.
- Tests infer their `fails` rows automatically, so `?` works in tests without repeating `fails`.
- Recursion works normally, but there is no guaranteed tail call elimination. Use `loop` with `continue(...)` for unbounded iteration.
- See [Services: needs, fails, and provide](services-needs-fails-provide.html) and [Error handling](error-handling.html) for more on `needs` and `fails`.

## Runtime contracts (`requires` / `ensures`)

```blood
fn divide(n: u64, d: u64) -> u64
    requires d > 0
    ensures { r => r <= n } {
    n / d
}
```

- Allowed on free functions only (not trait/impl methods, services, or intrinsics).
- Clauses must be pure, total, and return `bool`. `ensures` binds the result as `r`.
- Failures trap at runtime (`RequiresViolation` blames the caller; `EnsuresViolation` blames the callee, skipped on `fail`).

## Parameters: read, `mut`, and `move`

```blood
fn bump(mut n: u64) { n += 1 }
fn consume(move s: str) -> u64 { s.len() }

let count = 1
bump(mut count)            // repeat mut at call site
let len = consume(move text)
```

| Parameter | Meaning | Call site |
| --- | --- | --- |
| `x: T` | Read-only borrow (cannot mutate or move out) | `f(x)` |
| `mut x: T` | Exclusive borrow (mutates caller's value) | `f(mut x)` (dot receiver supplies `mut` automatically) |
| `move x: T` | Takes ownership | `f(move x)` (temporaries move automatically) |

- Wrong convention at a call site fails with `convention_mismatch`.
- Writing a read borrow fails with `cannot_mutate_immutable_borrow`; moving out of one fails with `moved_read_param`.
- See [Ownership and borrowing](ownership-borrowing.html) and [Mut, move, and views](mut-move-views.html).

## Methods and visibility

Methods are free functions beside the type in the same namespace. There is no `self` keyword (`self` is reserved; use `r#self` if needed).

```blood
pub struct Queue {
    pub name: str
    priv items: Vec<u64>
}

pub fn Queue.new(move name: str) -> Queue { Queue { name, items: [] } }
pub fn Queue.push(mut q: Queue, item: u64) { q.items.push(item) }
pub fn Queue.len(q: Queue) -> u64 { q.items.len() }

let q = Queue.new("jobs")
q.push(3)          // dot call supplies mut automatically
```

- Companion naming conventions: `Type.new`, `Type.from_*`, `Type.with_capacity`, `Type.open`.
- `Self` names the implementing type only inside a trait `impl` block.
- `priv fn Type.f` is visible only in its own file; `pub` exports it. Write `pub`/`priv` explicitly on new code. See [Files, namespaces, and visibility](files-namespaces-visibility.html).

## Labeled arguments (option structs)

Trailing labels fill a single defaulted struct parameter so long option lists stay readable.

```blood
pub struct Paging {
    pub offset: u64 = 0
    pub limit: u64 = 10
}

fn list(prefix: str, paging: Paging) -> str {
    "$prefix ${paging.offset} ${paging.limit}"
}

list("ab", offset: 5)           // same as list("ab", .{ offset: 5 })
list("ab", offset: 2, limit: 3)
```

Labels only fill a trailing struct parameter, never ordinary positional parameters (`prefix: "ab"` is invalid).

## Closures

Write closures with `{ params => body }` (older `|x| x + 1` still parses). Trailing closures attach on the same line after parentheses.

```blood
let evens = xs.filter { x => x % 2 == 0 }
let total = xs.fold(0u64) { acc, x => acc + x }
items.sort_by { (a: Item, b: Item) -> Ordering => b.n.cmp(a.n) }

invoke() { 42 }        // zero-arg trailing closure
invoke({ => 42 })      // zero-arg argument closure
```

- Parameters default to read borrows. Unannotated parameters inherit `mut` from the expected callback type; `move` stays explicit.
- Parenthesize parameters when writing a return type: `{ (x: T) -> R => body }`.
- Inside `if`, `while`, `match`, and `for` headers, wrap callback calls in parentheses: `if (xs.any { x => x > 0 })`.

## Function types and stored pointers

```blood
fn apply_twice(x: u64, f: u64 -> u64) -> u64 { f(f(x)) }
fn each(x: u64, f: u64 -> u64 fails E) -> u64 fails E { f(x)? }

fn double(x: u64) -> u64 { x * 2 }
let f: fn(u64) -> u64 = double
let g: fn(u64) -> u64 = { x => x + 1 }
```

| Type | Meaning |
| --- | --- |
| `A -> B` | Callback taking one read borrow (right-associative: `A -> B -> C` is `A -> (B -> C)`) |
| `() -> R`, `(A, B) -> R` | Zero or multiple parameters (`((A, B)) -> R` for a single tuple) |
| `(mut T) -> R`, `(move T) -> R` | Mutating or owning callback parameter |
| `T -> T from { f }` | Result may borrow from `f` |
| `fn(A) -> B` | Stored function pointer (no captures, no `needs`, no `fails`) |

- Capturing closures cannot be stored or returned (`second_class_closure`). Pass them straight to the call or pass the data as arguments.
- Call a function pointer stored in a struct field by binding it first: `let run = job.run; run(2)`.
- Wrap a generic or `requires` function in `{ x => f(x) }` to pass it as a callback value.

:::trap No capturing stored closures
`let f: fn(u64) -> u64 = { x => x + offset }` fails when `offset` is a local variable. Pass capturing closures inline at the call site instead.
:::

:::exercise Fee helper with labels and a closure
Write `struct Fee { pub flat: u64 = 0, pub percent: u64 = 0 }` (`@derive(Copy, Eq)`), `fn charge(amount: u64, fee: Fee) -> u64` returning `amount - fee.flat - amount * fee.percent / 100u64`, and `fn Fee.net(fee: Fee, amount: u64) -> u64`. Test a labeled call, the method, and mapping `[5, 10, 15]` through `charge(x, flat: 1)`.

:::answer Show the code
```blood
@derive(Copy, Eq)
struct Fee {
    pub flat: u64 = 0
    pub percent: u64 = 0
}

fn charge(amount: u64, fee: Fee) -> u64 {
    amount - fee.flat - amount * fee.percent / 100u64
}

fn Fee.net(fee: Fee, amount: u64) -> u64 {
    charge(amount, fee)
}

test "fee helper" {
    let fee = Fee { flat: 50, percent: 10 }
    assert charge(1000, flat: 50, percent: 10) == 850
    assert fee.net(1000) == 850
    let paid = ([5u64, 10, 15]).map { x => charge(x, flat: 1) }
    assert paid[2] == 14
}
```
:::
:::

## What comes next

Continue with [Structs, defaults, and update syntax](structs-defaults-update.html) or [Enums and pattern matching](enums-pattern-matching.html). See the [command-line capstone](capstone-cli.html) for a full working app.
