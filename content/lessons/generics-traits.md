Generics specialize definitions at compile time; traits declare behavior that types implement statically. There are no trait objects (`dyn Trait` is `unsupported_type`).

## Generic functions

```blood
pub fn twice<T>(x: T, f: T -> T from { f }) -> T {
    f(f(x))
}

pub fn max_of<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {
    if a.cmp(b) is .Less { b } else { a }
}

pub fn none_of<T>() -> Option<T> { .None }

twice(2u64) { x => x * 3 }   // 18 (type inferred)
none_of<u64>()               // explicit type argument (no ::)
```

- `from { f }` on a callback means its return value may borrow only from `f`, not from the argument or caller locals.
- Pass explicit type args in angle brackets (`Map.new<str, u64>()`), or let a `let` annotation infer them.

## `Discard` and linear values

Plain `<T>` on `fn`, `impl`, or `trait` implies `T: Discard`. Use `<T: ?Discard>` to accept linear values too (and consume or return them on every path, or `linear_not_consumed`).

```blood
pub fn pass<T: ?Discard>(move x: T) -> T { x }
pub fn duplicate<T: std.Clone>(x: T) -> T { x.clone() }

pub struct Slot<T> { pub value: T }         // struct/enum headers have no implicit Discard
pub struct PlainSlot<T: Discard> { pub value: T }
```

- Do not put `?Discard` on `struct`/`enum` headers, and do not combine `?Discard` with `Discard`, `Clone`, or `Copy`.
- Error types in `fails { E }` must satisfy `Discard`.

## Traits and `impl` blocks

```blood
pub trait Label {
    fn label(x: Self) -> str
}

@derive(Copy)
pub struct Point { pub x: u64, pub y: u64 }

impl Label for Point {
    fn label(x: Point) -> str { "(${x.x}, ${x.y})" }
}

pub fn render<T: Label>(x: T) -> str {
    x.label()            // or Label.label(x)
}
```

- Trait methods may take `mut`, return views (`from { ... }`), and declare `fails { E }`.
- Orphan rule applies: an `impl` must reference a local trait or local type.
- Blanket impls (`impl<T> Trait for T`) are refused (`blanket_impl`).
- Generic trait methods are not yet supported (`not_built_yet`).

:::trap Traits are pure
Trait and `impl` methods cannot declare `needs { S }` (`old_syntax`). For capability-bearing operations (like filesystem or clock), use a `service` with a `layer` instead. See [Services: needs, fails, and provide](services-needs-fails-provide.html).
:::

## Operator traits: `Eq` and `Ord` only

Only two traits control operators: `std.Eq` (`==`, `!=`) and `std.Ord` (`<`, `<=`, `>`, `>=` via `cmp` returning `.Less`, `.Equal`, `.Greater` plus `unordered`). Arithmetic operators cannot be overloaded.

```blood
impl std.Eq for Version {
    fn eq(a: Version, b: Version) -> bool {
        a.major == b.major && a.minor == b.minor
    }
}

impl std.Ord for Version {
    fn cmp(a: Version, b: Version) -> std.Ordering {
        match a.major.cmp(b.major) {
            .Equal => a.minor.cmp(b.minor),
            other => other,
        }
    }
    fn unordered(_v: Version) -> bool { false }
}
```

- Never implement or derive structural traits (`std.Clone`, `std.Copy`, `std.Discard`, `std.Storable`, `std.Portable`, `std.Shareable`). Writing `impl std.Clone` or `@derive(Clone)` fails.
- Use `.clone()` to deep-copy owned values (requires `T: std.Clone` in generic code). On a `view T`, `.clone()` only copies the borrow; use `.to_owned()` or `.to_vec()`.

## Generic container example

```blood
pub struct Stack<T> { priv items: Vec<T> }

pub fn Stack.new<T: ?Discard>() -> Stack<T> { Stack<T> { items: [] } }
pub fn Stack.push<T: ?Discard>(mut s: Stack<T>, move x: T) { s.items.push(move x) }
pub fn Stack.pop<T: ?Discard>(mut s: Stack<T>) -> Option<T> { s.items.try_pop() }
```

Using `?Discard` on the methods lets `Stack<T>` hold linear values as well as normal ones.

:::exercise Generic trait and bound
Write `trait Named { fn name(x: Self) -> str }`, implement it for `@derive(Copy) struct Item { pub id: u64 }` returning `"item-${x.id}"`, and write `pub fn greet<T: Named>(x: T) -> str` returning `"hello ${x.name()}"`.

:::answer Show the code
```blood
pub trait Named { fn name(x: Self) -> str }

@derive(Copy)
pub struct Item { pub id: u64 }

impl Named for Item {
    fn name(x: Item) -> str { "item-${x.id}" }
}

pub fn greet<T: Named>(x: T) -> str { "hello ${x.name()}" }

test "greet" {
    assert greet(Item { id: 7 }) == "hello item-7"
}
```
:::
:::

## What comes next

Continue with [Derives and compile-time code generation](derives.html), [Linear types, Box, and Shared](linear-types-box-shared.html), or [Refinement types](refinement-types.html).
