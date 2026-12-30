Generics let one definition work for many types, with the compiler generating the concrete version at each use. Traits name the behavior a type must provide, and bounds on type parameters say which traits are available inside the definition. Blood's dispatch is static: there are no trait objects, and `dyn Trait` is refused as `unsupported_type`. This lesson covers generic functions and containers, type argument inference, the `Discard` rules around linear values, trait declarations and impl blocks, and the two operator traits `std.Eq` and `std.Ord`.

## Generic functions and inference

A generic function lists type parameters in angle brackets before its value parameters. Type arguments are inferred from the argument types and from the expected result type; write them explicitly only when nothing else fixes them.

```blood
namespace demo.generics

/// Applies `f` twice, passing the result of the first call into the second.
pub fn twice<T>(x: T, f: T -> T from { f }) -> T {
    f(f(x))
}

/// Returns the larger of two values.
pub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {
    match a.cmp(b) {
        .Less => b,
        _ => a,
    }
}

/// Has no arguments to infer `T` from, so callers name the type.
pub fn none_of<T>() -> Option<T> {
    .None
}

test "generic calls infer their type arguments" {
    assert twice(2u64) { x => x * 3 } == 18
    assert biggest(3u64, 9u64) == 9u64
    let n = none_of<u64>()
    assert n is .None
}
```

`T -> T` is a function or closure parameter type: it takes one bare read-borrow parameter and returns a value. The `from { f }` clause is the lender row on the callback type. It states that a value returned by the callback may borrow only from the callback value `f` itself, not from the argument passed to it or from other caller locals. This matters because `T` can be instantiated with a view type; the row keeps borrowing safe without a heap allocation and lets a capturing closure be passed straight into the call.

Explicit type arguments use the same angle-bracket spelling without any `::` separator: `none_of<u64>()`, `Vec.with_capacity<Line>(8)`, `Map.new<str, u64>()`. A slot from a `let` annotation can also supply the type, so `let v: Vec<Line> = []` and `let counts: Map<str, u64> = Map.new()` need no turbofish at all.

## Discard bounds and linear values

`Discard` is the structural marker for values that may be dropped unused. A plain `<T>` on a `fn`, `impl`, or `trait` implies `T: Discard`, so a linear value cannot be passed to a plain generic definition (`type_argument`):

```blood
/// Plain `<T>` accepts discardable types only: the compiler adds T: Discard.
pub fn drop_it<T>(_x: T) -> u64 {
    0u64
}

/// `?Discard` accepts both discardable and linear values.
pub fn pass<T: ?Discard>(move x: T) -> T {
    x
}

/// Clone is built in, but a type parameter needs the Clone bound to call `.clone()`.
pub fn duplicate<T: std.Clone>(x: T) -> T {
    x.clone()
}
```

Write `<T: ?Discard>` when the body can accept a linear value; the body must then consume or return `T` on every path or the checker reports `linear_not_consumed`. Putting `?Discard` beside `Discard`, `Clone`, or `Copy` is refused: choose the exact bound you mean.

Data headers behave differently. `struct` and `enum` headers have no implicit `Discard`, because storing a linear value in a field is legal and useful:

```blood
/// Accepts any T, including linear ones.
pub struct Slot<T> {
    pub value: T
}

/// Opts in to a plain bound: only discardable types may be stored here.
pub struct PlainSlot<T: Discard> {
    pub value: T
}
```

Use `<T: ?Discard>` on a function or handwritten `impl` that handles linear values; do not put `?Discard` on a `struct` or `enum` header (the header has no implicit `Discard` to relax), and do not pair it with `Clone` or `Copy`. Failure types in `fails { E }` must satisfy `Discard`, otherwise the checker reports `invalid_error_type`. Handwritten generic impls that accept linear elements declare `impl<T: ?Discard>`, while full-arity `@derive` impls relax their target parameters automatically unless a bound names `Discard`, `Clone`, or `Copy`.

## Traits and impl blocks

A trait declares operations in terms of `Self`. Implement it with `impl Trait for Type` and give each operation the same signature, spelled with the concrete type instead of `Self` if you like. With `T: Trait` in scope you can call the trait operation on values, using either method-call syntax (`x.label()`) or the qualified trait call (`Label.label(x)`).

```blood
namespace demo.labels

/// Text tag for a value.
pub trait Label {
    fn label(x: Self) -> str
}

@derive(Copy)
pub struct Point { pub x: u64, pub y: u64 }

impl Label for Point {
    fn label(x: Point) -> str { "(${x.x}, ${x.y})" }
}

pub fn render<T: Label>(x: T) -> str {
    x.label()
}

@derive(Copy)
pub struct Pair2<T> { pub first: T, pub second: T }

impl<T: Label> Label for Pair2<T> {
    fn label(x: Pair2<T>) -> str {
        let a = Label.label(x.first)
        let b = Label.label(x.second)
        "($a, $b)"
    }
}

test "trait dispatch through bounds" {
    assert render(Point { x: 1, y: 2 }) == "(1, 2)"
    let pair = Pair2 { first: Point { x: 1, y: 2 }, second: Point { x: 3, y: 4 } }
    assert render(pair) == "((1, 2), (3, 4))"
}
```

Trait operations can take a `mut` receiver, return borrowed views with `from { ... }`, and declare `fails { E }`. An implementation may use `Self` or the concrete type in its header. Its `from` row must stay within the lenders the trait declared for that result: an implementation cannot promise to return a view that borrows from a different parameter than the trait row allows.

They cannot declare `needs`:

```blood
pub trait Bump {
    fn bump(mut x: Self)
}

pub struct Counter { pub n: u64 }

impl Bump for Counter {
    fn bump(mut x: Counter) { x.n += 1 }
}

test "trait method changes its receiver" {
    let c = Counter { n: 0 }
    c.bump()
    assert c.n == 1
}
```

:::trap Traits are pure
A `trait` or `impl` method that writes `needs { S }` is rejected with `old_syntax`: *a trait method cannot declare `needs`; traits are strictly pure - use a `service` and `layer` for capability-bearing operations*. Trait default methods also refuse `needs`, `requires`, `ensures`, and `@inline`; trait operations that are generic at the method level are not built yet (`not_built_yet`). When a capability such as the filesystem or a clock is part of the contract, model it as a `service` with a `layer` instead of a trait; see [Services: needs, fails, and provide](services-needs-fails-provide.html).
:::

There is no trait-object dispatch. `dyn Trait` is `unsupported_type`; choose a generic bound such as `<T: Label>`, a closed `enum`, or a `service` with layers. Implementations must respect the orphan rule: an `impl` needs either the trait or an uncovered local head type in the current package. Blanket impls such as `impl<T> Trait for T` are refused (`blanket_impl`); use a helper function or a default trait method instead.

## Operator traits: Eq and Ord only

Two traits control operators. `==` and `!=` dispatch through `std.Eq.eq`, and `<`, `<=`, `>`, and `>=` dispatch through `std.Ord.cmp` (plus `unordered` to describe values without a total numeric order, such as NaN). These are the only operator traits. Arithmetic, bitwise, logical, and unary operators are built in and cannot be overloaded, and there is no `as` cast: write `x.to_u64()`.

Derive both when field-by-field comparison is what you want, or implement them by hand for custom logic. `Ord.cmp` returns `std.Ordering` with `.Less`, `.Equal`, and `.Greater`.

```blood
namespace demo.versions

@derive(Copy)
pub struct Version { pub major: u64, pub minor: u64 }

impl std.Eq for Version {
    fn eq(a: Version, b: Version) -> bool {
        a.major == b.major && a.minor == b.minor
    }
}

impl std.Ord for Version {
    fn cmp(a: Version, b: Version) -> std.Ordering {
        match a.major.cmp(b.major) {
            .Equal => a.minor.cmp(b.minor),
            _ => a.major.cmp(b.major),
        }
    }

    fn unordered(_v: Version) -> bool {
        false
    }
}

test "comparison operators use Eq and Ord" {
    let early = Version { major: 1, minor: 2 }
    let late = Version { major: 1, minor: 3 }
    assert early == early && early != late
    assert early < late && late > early
}
```

Never implement or derive the structural traits yourself. `std.Clone`, `std.Copy`, `std.Discard`, `std.Storable`, `std.Portable`, and `std.Shareable` are decided structurally from a type's parts; writing `impl std.Clone` or another structural impl is refused with `unsupported_type`. `@derive(Clone)` and `@derive(std.Clone)` are refused with `derive_attr`; `.clone()` is built into the language. Put `@derive(Copy)` on a struct or enum whose fields all copy bitwise, and never write `copy struct`.

`.clone()` duplicating an owner is the normal way to make two owners; for a reference-holding value it deep-copies according to the type's parts. In generic code `.clone()` requires a `std.Clone` bound, while in concrete code it works whenever the type's parts are `Clone`. `Packet` below owns its fields, so cloning it produces two independent `bytes` vectors:

```blood
pub struct Packet { pub name: str, pub bytes: Vec<u8> }

test "clone makes an independent owner" {
    let p = Packet { name: "ping", bytes: [1u8, 2u8] }
    let q = p.clone()
    q.bytes.push(3u8)
    assert q.bytes.len() == 3
    assert p.bytes.len() == 2
}
```

Views are the exception: `.clone()` on a `view T` or a borrowed slice keeps the borrow rather than copying the underlying data. Use `.to_owned()` on a `view T` or `view str` when you need an owner, and `.to_vec()` on a slice; both live in [Clones and the clone ladder](clones-clone-ladder.html).

## Generic containers in practice

Generic containers apply the same rules: the header `struct Stack<T>` takes any `T`, and each companion method declares `?Discard` so the stack accepts linear items too. `Vec<T>`, `Map<K, V>`, `Set<T>`, `Option<T>`, and `Result<T, E>` follow the same pattern, adding `Clone`, `Eq`, `Hash`, or `Ord` bounds only on the methods that need them.

```blood
namespace demo.stack

pub struct Stack<T> {
    priv items: Vec<T>
}

pub fn Stack.new<T: ?Discard>() -> Stack<T> {
    Stack<T> { items: Vec.new<T>() }
}

pub fn Stack.push<T: ?Discard>(mut s: Stack<T>, move x: T) {
    s.items.push(move x)
}

pub fn Stack.pop<T: ?Discard>(mut s: Stack<T>) -> Option<T> {
    s.items.try_pop()
}

pub fn Stack.len<T: ?Discard>(s: Stack<T>) -> u64 {
    s.items.len()
}

test "generic stack round trip" {
    let s = Stack.new<u64>()
    s.push(1)
    s.push(2)
    assert s.len() == 2
    assert s.pop() == .Some(2)
    assert s.pop() == .Some(1)
    assert s.pop() == .None
}
```

The field is `priv`, so only code in the same package and namespace can construct or destructure `Stack<T>`; the `Stack.*` companions are the public entry points. Because `Stack.new` and `Stack.pop` are generic and carry `?Discard`, the same `Stack` type can hold a `u64` or a linear resource; a plain `<T>` on those functions would reject the linear case at `type_argument`. If a method needs to clone an element, add a `Clone` bound to that method only; callers of `push` and `pop` keep the wider `?Discard` contract.

:::exercise A generic trait and bound
Write a trait `Named` with `fn name(x: Self) -> str`, implement it for a `Copy` struct `Item { pub id: u64 }` whose `name` returns `"item-${x.id}"`, and write `pub fn greet<T: Named>(x: T) -> str` returning `"hello ${x.name()}"`. Add a test for `Item { id: 7 }`.

:::answer
```blood
pub trait Named {
    fn name(x: Self) -> str
}

@derive(Copy)
pub struct Item { pub id: u64 }

impl Named for Item {
    fn name(x: Item) -> str { "item-${x.id}" }
}

pub fn greet<T: Named>(x: T) -> str {
    "hello ${x.name()}"
}

test "greet uses the bound" {
    assert greet(Item { id: 7 }) == "hello item-7"
}
```

`greet` is generic with the `Named` bound, so `x.name()` resolves statically to the `Item` implementation. The interpolation `${x.name()}` calls the trait method inside the format string, and `${x.id}` prints the `u64` field with `Show`.
:::
:::

## What comes next

Next, [Derives and compile-time code generation](derives.html) shows how `@derive(...)` writes the trait impls you would otherwise write by hand, including `Eq`, `Ord`, `Hash`, and `Show`. For the ownership rules behind `Discard`, `move`, and linear values, read [Linear types, Box, and Shared](linear-types-box-shared.html). The runtime contracts on ordinary functions are covered in [Refinement types](refinement-types.html).
