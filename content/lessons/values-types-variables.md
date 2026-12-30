Blood's value model is small and explicit. Numbers are fixed-width, text is UTF-8, containers come in owned and borrowed forms, and the compiler infers types when the slot makes them obvious. Variables are mutable by default, and conversions are written as methods rather than casts.

This lesson covers the primitive types, floats and fused multiply-add, strings and characters, tuples, arrays, slices, `Vec`, `Option`, `Result`, `Box`, `view T`, type aliases and refinement types, and how `let`, inference, and numeric conversions behave.

## Integers, booleans, and literals

Integers come in eight signed and unsigned widths: `u8`, `u16`, `u32`, `u64`, `i8`, `i16`, `i32`, and `i64`. There is no `usize`; lengths and indices use `u64`. Limits live on each type's companion: `std.u64.MAX`, `std.i64.MIN`, `std.u8.MAX`, and so on. `bool` is `true` or `false`. `()` is the unit value returned by functions that produce nothing.

```blood title="integers.blood"
test "integer slots and suffixes" {
    let byte: u8 = 255
    let count: u64 = 5
    let offset = 1u8
    assert byte == 255 && count == 5 && offset == 1
    assert std.u8.MAX == 255
    assert std.i64.MAX == 9223372036854775807
    assert true && !false
}
```

Integer literals take their type from the slot they fill or from the other operand, so `let count: u64 = 5` needs no suffix. When nothing fixes the type, write a suffix such as `1u8`, `5u64`, or `3i64`; otherwise the compiler reports `untyped_literal`. Character literals follow the same rule and take the integer type of their slot.

Arithmetic is checked in every build mode. `+`, `-`, `*`, unary `-`, division, remainder, and shift counts trap on overflow, division by zero, or an out-of-range shift unless you opt into wrapping with `@overflow(wrap)` or use the `checked_*` and `wrapping_*` helpers. `/` truncates toward zero and `%` keeps the sign of the left operand.

## Floats and fused multiply-add

`f32` and `f64` are IEEE-754 floats. Suffix a literal when no slot fixes its width, as in `1.5f32` or `2.0f64`; otherwise the surrounding type determines it.

Plain `*` and `+` are never fused. In `a * b + c`, the product is rounded to the float type first and the addition is rounded again. That is deliberate, because it matches normal source-level semantics and avoids target-dependent results. When you want a single rounding, call `std.f32.fma(a, b, c)` or `std.f64.fma(a, b, c)`.

```blood title="floats.blood"
test "two roundings versus fma" {
    let a: f64 = 1.0f64 + std.f64.EPSILON
    let b: f64 = 1.0f64 - std.f64.EPSILON
    let c: f64 = -1.0f64
    assert a * b + c == 0.0f64
    assert std.f64.fma(a, b, c) == -(std.f64.EPSILON * std.f64.EPSILON)

    let half: f32 = 0.5f32
    assert half * 2.0f32 == 1.0f32
    assert 7.5f64 % 2.0f64 == 1.5f64
}
```

`(1 + e) * (1 - e) - 1` loses its small result when the multiplication rounds first; `fma` keeps it. Constants such as `std.f64.EPSILON`, `std.f64.NAN`, and `std.f64.INFINITY` live on the float companions. Float-to-integer conversions truncate toward zero and saturate: any NaN becomes `0`, and infinities or out-of-range values clamp to the destination's endpoint. The `to_i32_sat()` and `to_u32_sat()` helpers make saturation explicit on `f32` and `f64`.

## Strings, chars, and text views

`str` is owned UTF-8 text. A string literal such as `"blood"` is a `str` value, and `s.len()` returns its length in bytes as a `u64`. `str` is not a `Vec<u8>` and does not have a `char` collection baked in; use `s.chars()` for character iteration and `std.bytes.Bytes` for byte buffers.

Single-quoted literals such as `'a'`, `'\n'`, `','`, and `'\u{e9}'` are Unicode scalar values. There is no separate `char` type: the value takes the integer type of the slot it fills, and there is no `b'x'` byte literal. A `u8` slot rejects values above 127.

```blood title="text.blood"
test "text and characters" {
    let name: str = "blood"
    assert name.len() == 5

    let c: u8 = 'a'
    let e: u32 = '\u{e9}'
    assert c.to_u64() == 97
    assert e == 233

    let text: str = "blood language"
    let head: view str = text[0..5]
    let owned: str = head.to_owned()
    assert owned == "blood"
}
```

`view str` is a read-only borrow of text, so slicing `text[0..5]` does not allocate. It stays valid while `text` is alive. Call `.to_owned()` to get an independent `str`, or `.clone()` to duplicate an owner. Slicing at a non-UTF-8 boundary traps with `utf8_boundary`. Build text in place with methods such as `push`, `push_u64`, and `push_i64`, or with string templates like `"hi $name"` and `"total ${count}"`; there is no `+` on strings. The [text and Unicode lesson](text-unicode.html) goes deeper.

## Tuples, arrays, slices, Vec, and wrapper types

A tuple groups fixed positions of possibly different types: `(u64, str)`. Read fields with `.0` and `.1`, or bind them with a pattern. An array `[T; N]` has a fixed length encoded in its type. A slice `[T]` is a borrowed view of contiguous elements, and a `Vec<T>` is an owned, growable buffer. Functions that take `[T]` accept arrays, `Vec`s, and slices directly through auto-borrowing.

```blood title="containers.blood"
fn sum(xs: [u64]) -> u64 {
    let total: u64 = 0
    for x in xs {
        total += x
    }
    total
}

test "tuples, arrays, slices, and Vec" {
    let pair: (u64, str) = (7, "seven")
    assert pair.0 == 7 && pair.1 == "seven"
    let (n, word) = pair
    assert n == 7 && word == "seven"

    let fixed: [u64; 3] = [10, 20, 30]
    assert fixed[1] == 20
    assert sum(fixed) == 60

    let xs: Vec<u64> = [1, 2, 3]
    xs.push(4)
    assert xs.len() == 4
    assert sum(xs) == 10
}
```

`Option<T>` and `Result<T, E>` are prelude enums. Use `.Some(v)`, `.None`, `.Ok(v)`, and `.Err(e)` when the expected type is known, and `??` to supply a default for a missing or failed value. `Box<T>` holds one heap-owned value, which is how recursive structs and enums break an inline size cycle; `Box.new(x)` allocates, `.get()` clones the value out, `.view()` borrows it, and `.take()` moves it out while leaving the box empty.

```blood title="wrappers.blood"
test "optional, fallible, and boxed values" {
    let maybe: Option<u64> = .Some(9)
    assert (maybe ?? 0) == 9
    let none: Option<u64> = .None
    assert (none ?? 5) == 5

    let ok: Result<u64, str> = .Ok(4)
    let err: Result<u64, str> = .Err("bad")
    assert ok.is_ok() && err.is_err()

    let boxed = Box.new(7u64)
    assert boxed.get() == 7
}
```

`view T` is the general read-only borrow type, and `view str` is its text form. Views do not keep storage alive and are covered with the rest of ownership in [ownership and borrowing](ownership-borrowing.html) and [mut, move, and views](mut-move-views.html). `Vec`, `Map`, and `Set` have their own access and ownership rules in [collections](collections.html).

## Variables, inference, conversions, aliases, and refinements

`let` bindings are mutable by default. There is no `let mut`; writing it is rejected as old syntax. Repeat `mut` only on parameters and at call sites, where a function takes an exclusive borrow:

```blood title="variables.blood"
fn bump(mut n: u64) {
    n += 1
}

test "let is mutable" {
    let count: u64 = 0
    count += 1
    assert count == 1
    bump(mut count)
    assert count == 2
}
```

Type inference flows from the binding annotation, the expected return type, and the other operand. Annotate when the type is not obvious, or suffix a literal: `let n: u64 = 5` and `let n = 5u64` both work, while a bare literal with no context fails with `untyped_literal`.

Blood has no `as` cast. Conversions are methods named for the destination type, and they exist between distinct numeric types: `.to_u64()`, `.to_u32()`, `.to_u8()`, `.to_i64()`, `.to_f64()`, and the rest of the numeric family.

```blood title="conversions.blood"
test "numeric conversions" {
    let small: u8 = 255
    assert small.to_u64() == 255
    assert small.to_i16() == 255

    let signed: i64 = -4
    assert signed.to_u64() == std.u64.MAX - 3

    let big: u64 = 300
    assert big.to_u8() == 44
    assert big.to_u32() == 300

    let n: u32 = 7
    assert n.to_i64() == 7 && n.to_f64() == 7.0f64

    let ratio: f64 = 2.9f64
    assert ratio.to_u64() == 2
    let nan: f64 = std.f64.NAN
    let inf: f64 = std.f64.INFINITY
    assert nan.to_u64() == 0
    assert inf.to_u64() == std.u64.MAX
}
```

Integer-to-integer conversions are unchecked: narrowing keeps the low bits, and widening extends according to the source's signedness. `(-4i64).to_u64()` therefore wraps to `std.u64.MAX - 3`, while `300u64.to_u8()` keeps `44`. Clamp or range-check first when the mathematical value matters. Float-to-integer conversions truncate and saturate as shown above. There is no implicit conversion in the other direction; write `.to_f64()` or `.to_f32()` explicitly.

A type alias names another type with `type`, and a refinement type adds a `where` rule:

```blood title="types.blood"
type UserId = u64
type Percent = u64 where self <= 100

test "aliases and refinements" {
    let id: UserId = 42
    assert id == 42
    let fallback: Percent = 1
    let ok: Percent = Percent.check(60) ?? fallback
    let bad: Percent = Percent.check(101) ?? fallback
    assert ok.to_u64() == 60 && bad.to_u64() == 1
}
```

A `UserId` behaves exactly like a `u64`. A `Percent` value is checked against `self <= 100`: constructing `Percent(101)` traps, while `Percent.check(101)` returns `.None` so you can handle the failure. The [refinement types lesson](refinement-types.html) covers `where` rules, `.check`, and how they improve API boundaries.

:::tip Keep suffixes and annotations intentional

Prefer a binding annotation (`let total: u64 = 0`) when the type explains the value, and a suffix (`1u8`) only where a call or literal is otherwise ambiguous. Do not sprinkle suffixes on every number; they add noise when the slot already says the type.

:::

:::exercise Write one tested conversion helper

Write `fn clamp_u8(n: u64) -> u8` that returns `255` when `n > 255` and `n.to_u8()` otherwise, plus a test covering `0`, `255`, and `1000`. Also compute `std.f64.fma(2.0, 3.0, 4.0)` in the test.

:::answer Show the code

```blood title="convert.blood"
fn clamp_u8(n: u64) -> u8 {
    if n > 255 { 255 } else { n.to_u8() }
}

test "clamp and fma" {
    assert clamp_u8(0) == 0
    assert clamp_u8(255) == 255
    assert clamp_u8(1000) == 255
    assert std.f64.fma(2.0, 3.0, 4.0) == 10.0
}
```

`blood test` passes all four assertions. The guard in `clamp_u8` keeps the value in range before `to_u8()`, and `fma` performs the exact multiply-add with one rounding.
:::

:::
## What comes next

You can now name and combine Blood's core values, choose between owned and viewed text, and convert numbers without `as`. Continue with [operators, strings, and formatting](operators-strings-formatting.html) for the full expression surface, or review [ownership and borrowing](ownership-borrowing.html) now that `view`, `Vec`, and `Box` are in view. The [command-line capstone](capstone-cli.html) applies these types in a complete program.
