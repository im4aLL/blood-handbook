Blood has fixed-width numbers, UTF-8 text, explicit conversions, and `let` bindings that are mutable by default.

## Integers and booleans

```blood
let byte: u8 = 255
let count: u64 = 5
let offset = 1u8       // suffix when no type annotation is present
let ok: bool = true
```

| Category | Types | Notes |
| --- | --- | --- |
| Unsigned | `u8`, `u16`, `u32`, `u64` | No `usize`; lengths and indices use `u64` |
| Signed | `i8`, `i16`, `i32`, `i64` | Limits live on `std.i64.MIN`, `std.u8.MAX`, etc. |
| Boolean | `bool` | `true` or `false` |
| Unit | `()` | Returned by functions with no value |

- Untyped literals with no surrounding type fail with `untyped_literal`.
- Arithmetic traps on overflow, division by zero, and bad shifts in all build modes. Use `@overflow(wrap)` or `checked_*` / `wrapping_*` helpers to opt out.
- `/` truncates toward zero; `%` keeps the sign of the left operand.

## Floats

```blood
let price: f64 = 19.99
let half = 0.5f32
let r = std.f64.fma(2.0, 3.0, 4.0) // 10.0, single rounding
```

- Float types are `f32` and `f64`. Constants live on `std.f64.EPSILON`, `std.f64.NAN`, and `std.f64.INFINITY`.
- Plain `a * b + c` always rounds twice. Use `std.f64.fma` or `std.f32.fma` for a single rounding.

## Strings and characters

```blood
let name = "blood"
let n = name.len()            // 5 (byte length, u64)
let greeting = "hi $name"     // interpolation (no + on strings)

let slice: view str = name[0..3] // "blo", zero allocation
let owned: str = slice.to_owned()

let ch: u8 = 'a'              // 97
let e: u32 = '\u{e9}'         // 233
```

- `str` is owned UTF-8 text; use `.chars()` for characters and `std.bytes.Bytes` for raw bytes.
- `view str` borrows text without copying. Slicing mid-character traps with `utf8_boundary`.
- Single-quoted characters have no separate `char` type; they take the integer type of their slot (`u8` rejects values above 127, and there is no `b'x'` literal).
- Build text with `.push()`, `.push_u64()`, or interpolation like `"total ${count}"`.

## Tuples, arrays, slices, and Vec

```blood
let user: (u64, str) = (7, "ada")
let (id, handle) = user       // id = 7, handle = "ada"

let scores: [u64; 3] = [10, 20, 30]
let first = scores[0]

let items: Vec<str> = ["a", "b"]
items.push("c")               // len is 3
```

- Tuples also support indexed access: `user.0`, `user.1`.
- Functions taking a slice `[T]` accept arrays `[T; N]`, `Vec<T>`, and slices directly via auto-borrowing.

## Option, Result, Box, and view

```blood
let port: Option<u64> = .Some(8080)
let p = port ?? 80                   // 8080

let res: Result<u64, str> = .Ok(4)   // or .Err("bad input")
let ok = res.is_ok()                 // true

let boxed = Box.new(7u64)
let val = boxed.get()                // 7 (clones out)
```

- `Option<T>` and `Result<T, E>` are in the prelude. Use `??` for a fallback value.
- `Box<T>` holds one heap-owned value (useful for recursive types): `.view()` borrows it, `.get()` clones it, and `.take()` moves it out.
- `view T` is a read-only borrow of any value; it does not keep storage alive.

## Variables and mutability

`let` is mutable by default. There is no `let mut`.

```blood
fn add_one(mut n: u64) {
    n += 1
}

let count: u64 = 0
count += 1          // 1
add_one(mut count)  // 2 (repeat mut at the call site)
```

## Conversions

Blood has no `as` cast. Convert explicitly with `.to_<type>()` methods.

```blood
let small: u8 = 255
let wide = small.to_u64()      // 255
let back = 300u64.to_u8()      // 44 (unchecked, keeps low bits)
let whole = (2.9f64).to_u64()  // 2 (truncates and saturates)
```

| Conversion | Behavior |
| --- | --- |
| Integer to integer | Unchecked: narrowing keeps low bits, widening matches signedness (`(-4i64).to_u64()` wraps) |
| Float to integer | Truncates toward zero and saturates (`NaN` becomes `0`, `INFINITY` clamps to max); `.to_i32_sat()` / `.to_u32_sat()` are also available |
| Integer to float | Explicit with `.to_f32()` or `.to_f64()` |

## Type aliases and refinements

```blood
type UserId = u64
type Percent = u64 where self <= 100

let id: UserId = 42
let pct = Percent.check(60) ?? 1    // 60
let bad = Percent.check(101) ?? 1   // 1 (Percent(101) would trap)
```

See [refinement types](refinement-types.html) for more on `where` rules and `.check()`.

:::tip Keep suffixes minimal
Prefer a type annotation (`let count: u64 = 0`) when it clarifies the variable, and use suffixes (`1u8`) only where a literal would otherwise be ambiguous.
:::

:::exercise Clamp to u8
Write `fn clamp_u8(n: u64) -> u8` returning `255` when `n > 255` and `n.to_u8()` otherwise, then test it on `0`, `255`, and `1000`.

:::answer Show the code
```blood
fn clamp_u8(n: u64) -> u8 {
    if n > 255 { 255 } else { n.to_u8() }
}

test "clamp_u8" {
    assert clamp_u8(0) == 0
    assert clamp_u8(255) == 255
    assert clamp_u8(1000) == 255
}
```
:::
:::

## What comes next

Continue with [operators, strings, and formatting](operators-strings-formatting.html) for the full expression syntax, or read [ownership and borrowing](ownership-borrowing.html) for more on `view`, `Vec`, and `Box`. The [command-line capstone](capstone-cli.html) uses these types in a full program.
