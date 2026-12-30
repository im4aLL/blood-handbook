Functions are where Blood's effect and ownership rules meet: a signature says what a function reads, mutates, owns, needs, and may fail with. This lesson covers the exact signature order, tail returns and runtime contracts, `mut` and `move` parameters at the call site, methods and companion constructors on your own types, visibility for methods, labeled arguments that fill a struct parameter, and closures with their function types.

By the end you will be able to write a signature that says what it does without extra wrappers, call `mut` and `move` parameters correctly, organize behavior as methods on structs, pass small option structs with labels instead of long argument lists, and choose between an inline closure, a typed callback parameter, and a stored `fn(...)` pointer.

## Signatures, returns, and contracts

A function declaration puts the return type before the effect clauses:

```blood
fn write_line(path: str, line: str) -> () needs { std.sys.Fs } fails { std.sys.IoError } {
    std.sys.write_text(path, line)?
}
```

`needs { ... }` lists services the function uses, and `fails { ... }` lists the error types it may raise. The order matters: return type first, then `needs`, then `fails`, then the optional `requires` and `ensures` clauses. A unit function can omit `->` entirely; writing `-> ()` is also valid. Tests infer their failure rows, which is why a test block can call a failing function with `?` without repeating `fails`. Services and failures are covered in depth in [Services: needs, fails, and provide](services-needs-fails-provide.html) and [Error handling with ?, ??, catch, and try](error-handling.html).

The last expression of a body is the return value. You do not write `return` for it, and statements do not need semicolons. Use `return value` for an early exit from a branch or loop; a bare `return` yields `()`, as does a bare `break`. In a unit function, reaching the end of the body returns `()`; a function with a return type must produce that type on every path.

`requires cond` and `ensures { r => cond }` are runtime entry and exit contracts on free functions. They are not allowed on trait or implementation methods, service operations, or intrinsic operations. Clauses must be pure and total and return `bool`; they can read parameters, and `ensures` can read the result as `r`. A failing `requires` traps with `RequiresViolation` and blames the caller and call site; a failing `ensures` traps with `EnsuresViolation` and blames the callee, and it is skipped when the function leaves by failing. The clauses also feed the compiler's bounds prover and optimizer, so a guard like `requires d > 0` can remove a redundant check inside the body. They are runtime checks, not a general static proof system.

A function can call itself; recursion is ordinary. There is no guaranteed tail call elimination, so use `loop` with `continue(...)` when you need iteration that would otherwise grow the stack.

```blood title="src/functions.blood"
namespace functions_demo

@derive(Copy)
struct TooBig { n: u64 }

fn greet(name: str) -> str {
    "hello, $name"
}

fn classify(n: i64) -> str {
    if n < 0 {
        return "negative"
    }
    if n == 0 { "zero" } else { "positive" }
}

fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n }
}

fn factorial(n: u64) -> u64 {
    if n <= 1 { 1 } else { n * factorial(n - 1) }
}

fn ratio(n: u64, d: u64) -> u64
    requires d > 0
    ensures { r => r <= n } {
    n / d
}

test "signatures, returns, and contracts" {
    assert greet("ada") == "hello, ada"
    assert classify(-2) == "negative"
    assert classify(0) == "zero"
    assert classify(5) == "positive"
    assert checked(50)? == 50
    assert factorial(5) == 120
    assert ratio(9, 2) == 4
}
```

## Parameters, mutation, and call sites

A parameter without a keyword is a read borrow: the callee can read the value but cannot write it or move out of it. `mut x: T` is an exclusive borrow that can mutate the caller's place, and `move x: T` transfers ownership to the callee. Local bindings are mutable by default; there is no `let mut`.

Call sites repeat the convention for `mut` parameters: `bump(mut n)` passes a mutable place, and a dot receiver supplies its `mut` automatically, so `p.shift(3, 4)` and `q.push(item)` work when the method's first parameter is `mut`. For a `move` parameter, write `move x` at the call to make the transfer explicit; the callee takes ownership either way, and temporaries move on their own. Passing `mut x` to a read or move parameter, or passing a read borrow to a `mut` parameter, is `convention_mismatch`. Writing through a read borrow is `cannot_mutate_immutable_borrow`, and moving out of one is `moved_read_param`.

To return an owned value derived from a borrowed heap parameter, take the parameter by `move`, call `.clone()`, or return a `view T` that borrows the caller's value. Ownership and borrowing rules are covered in [Ownership and borrowing](ownership-borrowing.html) and [Mut, move, and views](mut-move-views.html).

```blood title="src/params.blood"
namespace params_demo

@derive(Copy, Eq)
struct Point { x: i64, y: i64 }

fn bump(mut n: u64) {
    n += 1
}

fn take_length(move s: str) -> u64 {
    s.len()
}

fn Point.shift(mut p: Point, dx: i64, dy: i64) {
    p.x += dx
    p.y += dy
}

test "mut, move, and method receivers" {
    let n = 1
    bump(mut n)
    assert n == 2

    let text = "hello"
    let len = take_length(move text)
    assert len == 5

    let p = Point { x: 1, y: 2 }
    p.shift(3, 4)
    assert p.x == 4 && p.y == 6
}
```

## Methods, companions, and visibility

A method is a function whose first parameter has the type it belongs to. Declare it beside the type in the same namespace, not inside the `struct` body:

```blood
pub fn Line.total(l: Line) -> u64 { l.qty * 3 }
```

The first parameter is an ordinary parameter with an ordinary name; Blood has no `self` receiver keyword. `self` is a reserved word (use `r#self` if you really need that name), and `Self` only names the implementing type inside a trait `impl` block, as in `fn eq(a: Self, b: Self) -> bool`. Refinement `where` clauses are the one place `self` means the value being checked. Call methods with a dot: `line.total()` for a read receiver, `p.shift(3, 4)` when the receiver is `mut`. The dot supplies the receiver's `mut` automatically.

Companion functions follow naming conventions on the type name: `Type.new(...)` constructs, `Type.from_*` converts, `Type.with_capacity` reserves, and `Type.open` opens a resource. `Point.new(3, 4)` is just a function whose name starts with the type and takes no receiver.

Visibility decides what other files and packages can reach. `pub` exports an item, field, method, or companion. A `priv` item is available in its own file and, by its bare name, in other files of its namespace and package; a `priv fn Type.method` is available only in its own file. A `priv` field can be read only in its declaring package, and it can be written, or its struct constructed, updated, or destructured, only in its namespace. Bare items currently parse as public, so write `pub` or `priv` explicitly on new code. [Files, namespaces, and visibility](files-namespaces-visibility.html) covers the full lookup rules.

```blood title="src/methods.blood"
namespace methods_demo

pub struct Queue {
    pub name: str
    priv items: Vec<u64>
}

pub fn Queue.new(move name: str) -> Queue {
    Queue { name, items: [] }
}

pub fn Queue.push(mut q: Queue, item: u64) {
    q.items.push(item)
}

pub fn Queue.len(q: Queue) -> u64 {
    q.items.len()
}

test "companion constructor and methods" {
    let q = Queue.new("jobs")
    q.push(3)
    q.push(4)
    assert q.name == "jobs" && q.len() == 2
}
```

```blood
namespace shop.cart

pub struct Line {
    pub sku: str
    priv qty: u64 = 1
}

pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}

priv fn Line.bulk(l: Line) -> bool {
    l.qty >= 10
}
```

In the `shop.cart` snippet above, `Line.total` is exported and `l.total()` works from other packages, while `Line.bulk` and `l.bulk()` belong only to this file. Other packages cannot read `l.qty`; inside the same package the value can be read, but building, updating, or destructuring `Line` is reserved to namespace `shop.cart`, so callers elsewhere go through `Line.total` and whatever constructors you expose.

## Labeled arguments and struct parameters

Long option lists become unreadable once a function has four boolean or numeric parameters. Blood's convention is to pass one named struct parameter with defaulted fields and let trailing call labels fill it. For `fn list(prefix: str, paging: Paging)`, the call `list("ab", offset: 5)` is exactly `list("ab", .{ offset: 5 })`: the `.{ ... }` literal takes its type from the expected parameter, and omitted fields take their defaults. A label never names an ordinary parameter; `prefix: "ab"` is not a call form. Multiple labels fill multiple fields, and a non-zero number of labels must fill one trailing struct parameter.

This keeps signatures short: `list("ab", offset: 2, limit: 3)` says only what changed, the default values live next to the struct fields, and tests stay readable. Structs with defaults and update syntax are covered in [Structs, defaults, and update syntax](structs-defaults-update.html).

```blood title="src/labels.blood"
namespace labels_demo

pub struct Paging {
    pub offset: u64 = 0
    pub limit: u64 = 10
}

priv fn list(prefix: str, paging: Paging) -> str {
    "$prefix ${paging.offset} ${paging.limit}"
}

test "labels fill a struct parameter" {
    assert list("ab", offset: 5) == "ab 5 10"
    assert list("ab", .{ offset: 5 }) == "ab 5 10"
    assert list("ab", offset: 2, limit: 3) == "ab 2 3"
}
```

:::tip Keep option structs small and explicit
Use labeled arguments when the struct parameter is a small bag of options with sensible defaults, such as `Paging { offset, limit }`. If the value has behavior or invariants of its own, give it a real type and pass it positionally. Labels do not hide a long parameter list; they replace a long parameter list with one readable options struct.
:::

## Closures and function types

A closure literal is written with braces and an arrow: `{ x => x + 1 }`. The brace form is canonical; the older pipe form `|x| x + 1` still parses but new code uses braces. Closure parameters default to read borrows. An unannotated parameter inherits `mut` when the expected callback binder is `mut`; `move` stays explicit. An explicit `: T` annotation stays immutable unless written `{ mut x: T => ... }`, and `{ move x: T => ... }` takes ownership. Omit `-> R` normally; when you do write a return type, parenthesize the parameter list: `{ (x: T) -> R => body }` or `{ () -> R => body }`. Inside closure parameter types, `(A, B)` is always a tuple; write `->` for a callback-typed parameter.

Pass a closure directly in argument position or as a trailing closure after the parentheses on the same line:

```blood
xs.filter { x => x.ok }
xs.fold(100u64) { acc, x => acc + x }
items.sort_by { (a: Item, b: Item) -> Ordering => b.n.cmp(a.n) }
```

A newline before `{` does not attach a trailing closure. Inside the headers of `if`, `while`, `match`, and `for`, parenthesize a callback call: `if xs.any({ x => x > 0 })` or `if (xs.any { x => x > 0 })`.

Zero-argument closures are the special case. For a trailing call, prefer `invoke() { body }` or `invoke() {}`; in argument position write `{ => body }` (`invoke({ => 42 })`). `invoke { => body }` also parses without parentheses, while `{ body }` alone stays an ordinary eager block and a bare `invoke { body }` is rejected. Those forms tell the parser that the braces are a callback, not a block.

Function types describe callbacks. `A -> B` is a callback taking one bare read-borrow parameter and returning `B`, and the arrow groups to the right, so `A -> B -> C` means `A -> (B -> C)`. Parenthesize zero, multiple, tuple, and modified parameters: `() -> R`, `(A, B) -> R`, `((A, B)) -> R` for one tuple parameter, `(mut T) -> R`, and `(move T) -> R`. `view` binds tighter than a bare arrow (`view [T] -> R` is `(view [T]) -> R`). `fn(A) -> B` is a stored function pointer type, and `fn(A) -> B -> C` groups as `fn(A) -> (B -> C)`.

A function type can carry optional clauses after its return type: `from { ... }` then `fails E`, and both bind to the rightmost arrow, so `A -> (B -> C) from { x } fails E` constrains the outer callback. `from { ... }` names the places the result may borrow from; `fails E` forwards a failure variable. The canonical callback helper is `fn twice<T>(x: T, f: T -> T from { f }) -> T { f(f(x)) }`. When a callback may fail, declare the same failure variable on the caller and propagate with `?`:

```blood
fn each(x: u64, f: u64 -> u64 fails E) -> u64 fails E {
    f(x)?
}
```

Here `E` is the failure variable: the callback may fail with whichever error type the call site supplies, and `each` passes it through.

Only a function or a closure with no captures, no `needs`, and no `fails` can be stored. Stored values have `fn(T) -> R` type and live in locals, struct fields, or enum payloads; call them like functions, typically by binding the field first (`let run = job.run; run(2)`). A non-capturing closure literal with an expected `fn(...)` type works too. A closure that captures a local cannot be stored, returned, or put in a field: the checker refuses with `second_class_closure` or `unsupported closure`. Pass capturing closures straight into the call that uses them, or copy the data you need into the callback's arguments. If you need to pass a generic function or a function with `requires` where a plain callback value is expected, wrap it in a non-capturing closure such as `{ x => f(x) }`.

```blood title="src/closures.blood"
namespace closures_demo

struct Item { key: str, n: u64 }

fn sort_desc(mut items: Vec<Item>) {
    items.sort_by { (a: Item, b: Item) -> Ordering => b.n.cmp(a.n) }
}

fn invoke(f: () -> u64) -> u64 {
    f()
}

test "closures go straight into calls" {
    let xs: Vec<u64> = [1, 2, 3, 4]
    let evens = xs.filter { x => x % 2 == 0 }
    let plus_one = xs.map { x => x + 1 }
    let total = xs.fold(0u64) { acc, x => acc + x }
    assert evens.len() == 2 && evens[0] == 2
    assert plus_one.len() == 4 && plus_one[0] == 2
    assert total == 10
    assert xs.any { x => x > 3 }
    assert xs.all { x => x > 0 }

    let items: Vec<Item> = [Item { key: "b", n: 1 }, Item { key: "a", n: 2 }]
    sort_desc(mut items)
    assert items[0].key == "a"
}

test "zero-argument closures" {
    let calls: u64 = 0
    let answer = invoke() {
        calls += 1
        42
    }
    assert answer == 42 && calls == 1
    assert invoke({ => 42 }) == 42
}
```

```blood title="src/fn_types.blood"
namespace fn_types_demo

fn double(x: u64) -> u64 {
    x * 2
}

fn apply_twice(x: u64, f: u64 -> u64) -> u64 {
    f(f(x))
}

fn run_twice(mut n: u64, bump: (mut u64) -> ()) -> u64 {
    bump(mut n)
    bump(mut n)
    n
}

fn twice<T>(x: T, f: T -> T from { f }) -> T {
    f(f(x))
}

struct Job {
    run: fn(u64) -> u64
}

test "function types, callbacks, and stored pointers" {
    assert apply_twice(3u64, { x => x + 1 }) == 5
    assert apply_twice(3u64, double) == 12
    assert twice(2u64) { x => x * 3 } == 18

    let n = 1
    let result = run_twice(mut n) { mut x => x += 1 }
    assert result == 3 && n == 3

    let f: fn(u64) -> u64 = double
    let g: fn(u64) -> u64 = { x => x + 1 }
    assert f(5u64) == 10 && g(5u64) == 6

    let job = Job { run: double }
    let run = job.run
    assert run(4u64) == 8
}
```

:::trap No self receiver, and no capturing stored closures
Methods are free functions whose first parameter has the type, so write `fn Line.total(l: Line) -> u64`, not `fn total(&self)`. `self` is reserved and cannot be used as a parameter name (use `r#self` if needed), and a `struct` body holds fields only. Separately, a stored `fn(T) -> R` cannot carry captures: `let f: fn(u64) -> u64 = { x => x + offset }` is refused when `offset` is a local. Keep the closure inline at the call, or pass `offset` as an explicit argument.
:::

:::exercise Labeled total with a method and a closure
Write `struct Fee { pub flat: u64 = 0, pub percent: u64 = 0 }` with `@derive(Copy, Eq)`, and `fn charge(amount: u64, fee: Fee) -> u64` returning `amount - fee.flat - amount * fee.percent / 100u64`. Add a method `fn Fee.net(fee: Fee, amount: u64) -> u64` that calls `charge(amount, fee)`. Test a labeled call `charge(1000, flat: 50, percent: 10)`, the method call `fee.net(1000)`, and a closure that maps `[5, 10, 15]` through `charge(x, flat: 1)`.

:::answer Fee exercise solution
```blood
namespace exercise_demo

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

test "labeled fee, method, and closure" {
    let fee = Fee { flat: 50, percent: 10 }
    assert charge(1000, flat: 50, percent: 10) == 850
    assert fee.net(1000) == 850

    let xs: Vec<u64> = [5, 10, 15]
    let paid = xs.map { x => charge(x, flat: 1) }
    assert paid[2] == 14
}
```
:::
:::

## What comes next

With signatures, methods, labeled arguments, and closures in hand, model your data with [Structs, defaults, and update syntax](structs-defaults-update.html), then move to alternatives and pattern matching in [Enums and pattern matching](enums-pattern-matching.html). To see these pieces assembled into a tested program, continue to the [Capstone: Build a command-line app](capstone-cli.html).
