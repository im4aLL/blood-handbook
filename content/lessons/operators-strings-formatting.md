Operators decide what a line of Blood computes, and text is how a program talks to its user, its logs, and its files. This lesson covers the operators you reach for every day: arithmetic, comparison, logic, bitwise operations, and ranges. It also covers the rules that surprise people coming from other languages: overflow and division traps, why only `==` and ordering are overloadable, and why `+` does not concatenate strings.

By the end you will be able to read and write arithmetic without guessing precedence, implement `Eq` or `Ord` on your own types when a derive does not fit, and build formatted text with interpolation, `push`, `std.text.join`, and `Show`. You will also know which string operations mutate a buffer in place and which return a new value.

## Arithmetic, comparison, and logic

Numbers never fall back to a default type silently when no slot fixes them. A literal takes its type from the field, parameter, or operator operand it flows into, or from a suffix such as `1u64`; otherwise the checker reports `untyped_literal`. There is no `as` cast. Convert explicitly with `x.to_u64()`, `x.to_i64()`, `x.to_u8()`, or `x.to_f64()`, which keep the low bits when narrowing.

Binary operators bind in this order, tightest first: unary `-`, `!`, and `~`; `*`, `/`, `%`; `+`, `-`; `<<`, `>>`; `&`; `^`; `|`; comparisons `<`, `<=`, `>`, `>=`; equality `==`, `!=`; `is`; `&&`; `||`; `??`; and `=`. All are left-associative except `??` and `=`, which group to the right. `&&` binds tighter than `||`, and both short-circuit. `!` is logical negation on `bool`; `~` flips every bit of an integer.

Integer `/` truncates toward zero, and `%` takes the sign of its left operand, so `a == (a / b) * b + a % b` holds. Overflow on `+`, `-`, `*`, and unary `-`, division by zero, signed `MIN / -1`, and shift counts at or past the width are checked by default in both development and release builds. They trap with `integer_overflow`, `division_by_zero`, or `shift_out_of_bounds`. `@overflow(wrap)` opts a function into wrapping arithmetic and masked shift counts, but division and remainder stay checked. The checked and wrapping method families give you the choice per call: `checked_add`, `checked_sub`, `checked_mul`, and `checked_neg` fail with `std.Overflow`, while `checked_div` and `checked_rem` fail with `std.DivByZero` for a zero divisor and `std.Overflow` for `MIN / -1`; `wrapping_add` and friends wrap on purpose.

Compound assignment (`+=`, `-=`, `*=`, `/=`, `%=`, `|=`, `&=`, `^=`, `<<=`, `>>=`) works on locals and `mut` places. Prefer `x += 1` to `x = x + 1`. For floats, `*` and `+` are never fused into one rounding; call `std.f32.fma` or `std.f64.fma` when you want a fused multiply-add.

Comparisons normally require both operand types to match, with two exceptions for unsigned integers: comparisons zero-extend the narrower unsigned side, and a shift with an unsigned left operand zero-extends a narrower unsigned count. Arithmetic, bitwise operators, and signed operands do not widen implicitly.

```blood title="src/operators.blood"
namespace operators_demo

test "precedence and arithmetic" {
    assert 2u64 + 3 * 4 == 14
    assert 1u64 + 2 << 3 == 24
    assert 1u64 | 6 ^ 3 & 5 == 1 | (6 ^ (3 & 5))
    assert 100u64 / 10 / 5 == 2
    assert (-7i64) / 2 == -3
    assert (-7i64) % 2 == -1
    assert -8i64 / 2 == -4
}

fn div(a: u64, b: u64) -> u64 {
    a / b
}

test "short circuit and compound assignment" {
    let n: u64 = 1
    n += 1
    n *= 3
    n <<= 2
    n |= 1
    assert n == 25

    assert (false && div(1, 0) == 0) == false
    assert true || div(1, 0) == 0
    assert true || false && false
}

test "limits and wrapping" {
    assert std.u64.MAX == 18446744073709551615
    assert std.i64.MIN == -9223372036854775808
    assert (std.i64.MAX).wrapping_add(1) == std.i64.MIN
}

test "narrow unsigned operands widen in comparisons and shifts" {
    let i: u32 = 2
    let x: u64 = 5
    assert i < x
    assert x >> i == 1
}
```

## Bitwise operations, shifts, and ranges

`&`, `^`, and `|` combine integer bits, `~` flips every bit, and `<<` and `>>` shift. `>>` is arithmetic on signed integers (it keeps the sign) and logical on unsigned integers. A shift count at or past the operand's width traps unless `@overflow(wrap)` is active. Compound forms `&=`, `|=`, `^=`, `<<=`, and `>>=` work on locals and mutable places.

Ranges are written `start..end` for a half-open range (the end is excluded) and `start..=end` for an inclusive range. `for i in 0..n` visits `0` through `n - 1`; `for i in 1..=n` visits `1` through `n`. Inclusive ranges never compute `end + 1`, so `for b in 0u8..=255u8` visits every `u8` without overflowing the bound. Range expressions are also values: a range becomes a `std.Range` or `std.InclusiveRange` cursor from `std.iter`, usable in a `for` loop or stepped by hand with `.next()`. Range patterns are not supported in `match`; use a guard instead, as [Enums and pattern matching](enums-pattern-matching.html) shows.

```blood title="src/bits.blood"
namespace bits_demo

test "bitwise and shifts" {
    assert 6u64 & 3 == 2
    assert 1u64 << 63 == 9223372036854775808
    assert ~0u64 == std.u64.MAX
    assert ~0i64 == -1
    assert -8i64 >> 1 == -4
}

test "ranges" {
    let n: u64 = 3
    let count: u64 = 0
    let last: u64 = 0
    for i in 0..n { count += 1 }
    for i in 1u64..=3u64 {
        last = i
        count += 1
    }
    assert count == 6 && last == 3
}
```

## Equality, ordering, and operator traits

Only two operators dispatch through traits in Blood. `==` and `!=` go through `std.Eq`, and `<`, `<=`, `>`, and `>=` go through `std.Ord`. Arithmetic, bitwise, logical, and unary operators stay built in and cannot be overloaded, so a custom `+` is not a thing you can write. Give your type a method such as `Vec2.add(a, b)` instead.

Deriving is the common route: `@derive(Eq)` makes `==` and `!=` work, and `@derive(Eq, Ord)` also makes the ordering operators work and gives you `.cmp(b)`. Derivation compares fields in order; derived `Ord` places enum variants by declaration order. Floats compare with IEEE equality for `Eq` (a NaN equals nothing, itself included), while `Ord` is total and places NaN after every number and equal to another NaN. `std.Ord.unordered(v)` reports the NaN case, and `std.num.min`, `max`, and `clamp` use it.

When a derive is not the right definition, implement the trait directly. `std.Eq` has one method, `fn eq(a: Self, b: Self) -> bool`. `std.Ord` has `fn cmp(a: Self, b: Self) -> Ordering` and `fn unordered(v: Self) -> bool`. `Ordering` is the prelude enum `Less`, `Equal`, `Greater`; `.then` chains a tie-break and `.reverse` swaps the sides.

```blood title="src/traits.blood"
namespace traits_demo

@derive(Copy, Eq, Ord)
struct Version {
    major: u64
    minor: u64
}

struct Weight {
    grams: u64
}

impl std.Eq for Weight {
    fn eq(a: Self, b: Self) -> bool {
        a.grams == b.grams
    }
}

impl std.Ord for Weight {
    fn cmp(a: Self, b: Self) -> std.Ordering {
        std.Ord.cmp(a.grams, b.grams)
    }

    fn unordered(_v: Self) -> bool {
        false
    }
}

@derive(Copy, Eq)
struct Vec2 { x: i64, y: i64 }

fn Vec2.add(a: Vec2, b: Vec2) -> Vec2 {
    Vec2 { x: a.x + b.x, y: a.y + b.y }
}

test "derived and manual traits" {
    let a = Version { major: 1, minor: 2 }
    let b = Version { major: 1, minor: 3 }
    assert a == a && a != b && a < b
    assert std.Ord.cmp(a, b) is Ordering.Less

    let light = Weight { grams: 10 }
    let heavy = Weight { grams: 50 }
    assert light != heavy && light < heavy
    assert std.Ord.cmp(heavy, light) is Ordering.Greater

    let p = Vec2 { x: 1, y: 2 }
    let q = Vec2 { x: 3, y: 4 }
    assert p.add(q) == Vec2 { x: 4, y: 6 }
}
```

:::tip Compare with Ord once
For sorting and ordering, reach for `Ord` implementations and `a.cmp(b)` rather than chains of `if` statements. `std.Vec.sort` and `sort_by` expect `Ord` comparators, and `Ordering.then` lets you sort by a second key without writing nested conditionals.
:::

## Strings: interpolation, escapes, raw strings, and chars

A `str` is UTF-8 text. Double-quoted string literals interpolate `$name` or `${expr}`. The value's type needs `std.Show`, and interpolation inserts its shown text; a derived `Show` prints the type name, so a `Status.Paid` variant becomes `Status.Paid { at: 3 }`, not `Paid`. A bare `$name` stops at the first character that cannot appear in a name: `"$user.name"` inserts `user` and then the literal text `.name`, so write `"${user.name}"`. `$$` is a literal dollar (`"$$name"` is `$name`), `$` before anything else is plain text (`"5$"`, `"$5"`), and `\$` is not an escape. Keywords such as `$if` and the bare `$_` are refused; write `"${r#if}"` for a variable with an escaped name.

String escapes are `\n`, `\r`, `\t`, `\0`, `\"`, `\'`, `\\`, `\xNN` for a byte, and `\u{...}` for a Unicode scalar. Unicode escapes always need the braces, and a surrogate is refused. Raw strings `r"..."`, `r#"..."#`, and `r##"..."##` are verbatim: no escapes and no interpolation, so `r"$name\n"` is the six characters `$`, `n`, `a`, `m`, `e`, backslash, `n`. Use more hashes when the text itself contains `"#`.

Block strings are opened with `"""` and must break the line after the opening quotes. Every content line has the closer's indentation removed, lines are joined with newlines, and the newline before the closing quotes is not included. Block strings still interpolate. Byte strings `b"..."` are fixed `[u8; N]` arrays, not text: they have no interpolation and no `\u{...}` escape.

A character literal in single quotes is a Unicode scalar value typed by its integer slot. `'\n'`, `'\t'`, `'\0'`, `'\''`, `'\\'`, `'\u{e9}'`, and ordinary characters like `','` all work, and a literal takes the integer type its slot needs (`let c: u8 = ','`). Values must fit the slot, so `u8` and `i8` reject anything above 127, and there is no `b'x'` form. With no slot, a character literal is `untyped_literal`; bind it first (`let gap: u8 = '?' - ' '`). Use `s.byte(i)` for one UTF-8 byte and `.chars()` for scalars; [Text and Unicode](text-unicode.html) covers boundaries and decoding.

```blood title="src/text_literals.blood"
namespace text_demo

@derive(Copy, Eq, Show)
enum Status { Idle, Busy { since: u64 } }

@derive(Show)
struct User {
    name: str
    age: u64
}

test "interpolation and derived Show" {
    let who = "ada"
    let user = User { name: "ada", age: 36 }
    assert "hi $who" == "hi ada"
    assert "${user.name} is ${user.age + 1}" == "ada is 37"
    assert "$user" == "User { name: ada, age: 36 }"
    assert "$$name" == r"$name"

    let idle = Status.Idle
    let busy = Status.Busy { since: 3 }
    assert "$idle" == "Status.Idle"
    assert "$busy" == "Status.Busy { since: 3 }"
    assert std.text.show(busy) == "Status.Busy { since: 3 }"
}

test "raw and block strings" {
    let path = r"C:\temp\new"
    assert path == "C:\\temp\\new"
    let quoted = r#"say "hi""#
    assert quoted == "say \"hi\""
    let bare = r"$name and \n stay put"
    assert bare == "$$name and \\n stay put"

    let count: u64 = 2
    let report = """
        count: $count
        done
        """
    assert report == "count: 2\ndone"
}

test "char and escape literals" {
    let text = "abc"
    let lower: u8 = 'a'
    let gap: u8 = '?' - ' '
    let newline: u8 = '\n'
    let e: u32 = '\u{e9}'
    assert text.byte(1) == 'b'
    assert lower == 97 && gap == 31 && newline == 10 && e == 233
    assert "tab\there\nline \"two\" \\ \x41\u{e9}" == "tab\there\nline \"two\" \\ A\u{e9}"
}
```

:::trap Interpolation and dollar pitfalls
`"$user.name"` interpolates the whole variable `user` and then prints the characters `.name`. Use `"${user.name}"`. A backslash before a dollar is not an escape in Blood; `"cost \$5"` is a syntax error. Write `"cost $$5"` to get a literal dollar sign, and remember that raw strings disable interpolation altogether.
:::

## Building and formatting text

There is no `+` on `str`, and that is deliberate: string concatenation allocates, and hiding it behind an operator makes quadratic loops easy to write. Format literals and `push` are the building blocks. `s.push(t)` appends `t` in place and returns unit; `s.push_u64(n)`, `s.push_i64(n)`, `s.push_byte(c)`, `s.push_char(c)`, and `s.push_quoted(t)` are the same shape. `clear()` empties a string while keeping its allocated capacity, and `std.text.with_capacity(n)` preallocates room when you know the size. `reserve(spare)` grows the block before a batch of pushes.

Other methods return new values rather than mutating the receiver: `trim()`, `trim_start()`, `trim_end()` return a trimmed `str` (the `_view` variants return `view str`); `replace(from, to)` returns a new string; `split(sep)` returns a `Vec<str>` of owned parts; `split_views(sep)` returns `Vec<view str>`; `lines()` returns `Vec<str>`; `clone()` copies an owner and `to_owned()` turns a `view str` into an owned `str`. Predicates such as `starts_with`, `ends_with`, `contains`, and `is_empty` read without allocating, `find(needle)` returns a byte offset or fails `NotFound`, and slicing `s[a..b]` borrows and traps `utf8_boundary` if it cuts a scalar.

Join pieces that already exist with `std.text.join(parts, sep)`, which takes `Vec<str>` plus a separator and returns one owned string. `std.text.show(x)` formats any `Show` value into a fresh `str`; when you are already accumulating text, call `std.Show.show(x, mut s)` or the interpolation form `"$x"` to avoid a temporary string. Integers show in decimal, floats in the shortest text that reads back the same, `bool` as `true` or `false`, and `str` as itself with no quotes. A derived `Show` formats a struct as `Name { field: value, ... }` and an enum variant as `Type.Variant`, `Type.Variant { field: value }`, or `Type.Variant { 0: value, 1: value }` for positional variants. You can also write `impl std.Show for Name { fn show(x: Self, mut s: str) { ... } }` by hand.

```blood title="src/build_text.blood"
namespace build_text_demo

fn receipt(item: str, cents: i64) -> str {
    let out = std.text.with_capacity(48)
    out.push(item)
    out.push(": ")
    out.push_i64(cents)
    out
}

test "append in place" {
    let s = "hi"
    s.push(", ")
    s.push("ada")
    s.push_u64(7)
    assert s == "hi, ada7"

    let out = ""
    std.Show.show(-7i64, mut out)
    out.push(" / ")
    out.push_u64(42)
    assert out == "-7 / 42"
}

test "value-returning methods and join" {
    let parts = "a,b,c".split(",")
    assert parts.len() == 3
    assert std.text.join(parts, "-") == "a-b-c"

    let padded = "  spaced  "
    assert padded.trim() == "spaced"
    assert padded == "  spaced  "
    assert padded.starts_with("  ") && padded.ends_with("  ")
    assert padded.replace(" ", "_") == "__spaced__"
    assert receipt("tea", 250) == "tea: 250"
}
```

:::tip Reuse a buffer in loops
Interpolation and `std.text.show` build a fresh string each time. In a loop that formats many rows, create one `str` with `std.text.with_capacity(n)`, push each line, write it out, then call `clear()` and reuse the same allocation. This also keeps numeric formatting allocation-free because `push_u64` and `push_i64` write decimal digits directly into the buffer.
:::

:::exercise Format an order line
Write a struct `Line { sku: str, price: i64 }` that derives `Eq` and `Show`, plus a function `fn describe(line: Line, qty: u64) -> str` that returns `SKU xQTY = TOTAL` using `push`, `push_u64`, and `push_i64`, where the total is `line.price * qty.to_i64()`. Add a test that checks the formatted line and that `"$line"` prints `Line { sku: ..., price: ... }`.

:::answer Order line solution
```blood
namespace order_demo

@derive(Eq, Show)
struct Line {
    sku: str
    price: i64
}

fn describe(line: Line, qty: u64) -> str {
    let out = std.text.with_capacity(48)
    out.push(line.sku)
    out.push(" x")
    out.push_u64(qty)
    out.push(" = ")
    out.push_i64(line.price * qty.to_i64())
    out
}

test "order line" {
    let line = Line { sku: "TEA-1", price: 250 }
    assert describe(line, 3) == "TEA-1 x3 = 750"
    assert "$line" == "Line { sku: TEA-1, price: 250 }"
}
```
:::
:::

## What comes next

Operators and text are the raw material; next you decide which code runs and how often. [Control flow: if, match, and loops](control-flow.html) covers `if` as an expression, `is` patterns, `for` over ranges and collections, and stateful `loop` blocks. From there, [Functions, methods, and closures](functions-methods-closures.html) shows how to package these expressions into reusable signatures. When you are ready to apply both, build the [Capstone: Build a command-line app](capstone-cli.html).
