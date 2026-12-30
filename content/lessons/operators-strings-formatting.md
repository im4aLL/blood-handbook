Blood checks integer overflow by default, has no `as` cast, only overloads `==` and ordering, and forbids `+` on strings.

## Arithmetic, comparison, and logic

```blood
2u64 + 3 * 4            // 14
1u64 + 2 << 3           // 24
(-7i64) / 2             // -3 (truncates toward zero)
(-7i64) % 2             // -1 (sign of left operand)

let n: u64 = 1
n += 1; n *= 3; n <<= 2; n |= 1   // 25

(std.i64.MAX).wrapping_add(1)     // std.i64.MIN
let i: u32 = 2
let x: u64 = 5
i < x                   // true (narrow unsigned zero-extends)
x >> i                  // 1 (narrow unsigned shift count zero-extends)
```

- **Precedence (tightest first):** unary `- ! ~`; `* / %`; `+ -`; `<< >>`; `&`; `^`; `|`; `< <= > >=`; `== !=`; `is`; `&&`; `||`; `??`; `=`. All left-associative except `??` and `=`.
- **No default integer type:** unconstrained literals fail with `untyped_literal`; add a suffix (`1u64`) or typed slot.
- **No `as` cast:** convert explicitly with `.to_u64()`, `.to_i64()`, `.to_u8()`, `.to_f64()` (keeps low bits when narrowing).
- **Traps (dev and release):** `+`, `-`, `*`, unary `-`, `/`, `%`, and shifts trap with `integer_overflow`, `division_by_zero`, or `shift_out_of_bounds`.
- **Opt-outs:** `@overflow(wrap)` wraps arithmetic and masks shifts (division stays checked). `checked_add`/`sub`/`mul`/`neg` fail `std.Overflow`; `checked_div`/`rem` fail `std.DivByZero` or `std.Overflow`; `wrapping_*` wraps.
- **Floats:** `*` and `+` are never fused; call `std.f32.fma` or `std.f64.fma`.

## Bitwise operations, shifts, and ranges

```blood
6u64 & 3                // 2
1u64 << 63              // 9223372036854775808
~0u64                   // std.u64.MAX
~0i64                   // -1
-8i64 >> 1              // -4 (arithmetic shift on signed)

for i in 0..3 {}        // 0, 1, 2 (std.Range)
for b in 0u8..=255u8 {} // 0..255 without overflow (std.InclusiveRange)
```

- `>>` is arithmetic on signed integers and logical on unsigned integers.
- Compound forms (`&=`, `|=`, `^=`, `<<=`, `>>=`) work on locals and `mut` places.
- Range patterns are not supported in `match`; use a guard instead ([Enums and pattern matching](enums-pattern-matching.html)).

## Equality, ordering, and operator traits

```blood
@derive(Copy, Eq, Ord)
struct Version { major: u64, minor: u64 }

struct Weight { grams: u64 }

impl std.Eq for Weight {
    fn eq(a: Self, b: Self) -> bool { a.grams == b.grams }
}

impl std.Ord for Weight {
    fn cmp(a: Self, b: Self) -> std.Ordering { std.Ord.cmp(a.grams, b.grams) }
    fn unordered(_v: Self) -> bool { false }
}
```

- Only `std.Eq` (`==`, `!=`) and `std.Ord` (`<`, `<=`, `>`, `>=`) are overloadable. Arithmetic, bitwise, logical, and unary operators are built in; define methods like `Vec2.add(a, b)` instead.
- Derived `Ord` compares fields in order and enum variants by declaration order.
- Floats use IEEE equality for `Eq` (NaN != NaN) and total order for `Ord` (NaN last, equal to NaN; `std.Ord.unordered(v)` checks NaN). `Ordering` variants: `Less`, `Equal`, `Greater` (with `.then` and `.reverse`).

:::tip Compare with Ord once
Use `a.cmp(b)` and `Ordering.then` for multi-key sorting; `Vec.sort` and `sort_by` expect `Ord` comparators.
:::

## Strings, escapes, raw strings, and chars

```blood
let who = "ada"
"hi $who"                           // "hi ada"
"${user.name} is ${user.age + 1}"   // "ada is 37"
"$$name"                            // "$name" (literal dollar)

r"C:\temp\new"                      // raw: no escapes, no interpolation
r#"say "hi""#                       // say "hi"
let report = """
    count: 2
    done
    """                             // "count: 2\ndone" (interpolates)

let lower: u8 = 'a'                 // 97
let e: u32 = '\u{e9}'               // 233
```

- `str` is UTF-8. Interpolation requires `std.Show`; derived `Show` prints `Status.Busy { since: 3 }`.
- Escapes: `\n`, `\r`, `\t`, `\0`, `\"`, `\'`, `\\`, `\xNN`, `\u{...}` (braces required; surrogates refused).
- Raw strings `r"..."`, `r#"..."#`, `r##"..."##` disable escapes and interpolation. Byte strings `b"..."` are `[u8; N]`.
- Single-quoted char literals take their integer slot (`u8`/`i8` reject > 127; no `b'x'`). Unconstrained char literals fail with `untyped_literal`. See [Text and Unicode](text-unicode.html).

:::trap Dollar pitfalls
`"$user.name"` interpolates `user` followed by `.name`; write `"${user.name}"`. `\$` is a syntax error; write `$$`.
:::

## Building and formatting text

```blood
let out = std.text.with_capacity(48)
out.push("tea")
out.push(": ")
out.push_i64(250)             // "tea: 250"

let parts = "a,b,c".split(",")
std.text.join(parts, "-")     // "a-b-c"
"  spaced  ".trim()           // "spaced"
"  spaced  ".replace(" ", "_") // "__spaced__"
```

| Operation | Behavior |
|---|---|
| `push`, `push_u64`, `push_i64`, `push_byte`, `push_char`, `push_quoted` | Append in place (no `+` on `str`) |
| `clear()`, `reserve(spare)`, `std.text.with_capacity(n)` | Reuse or preallocate capacity |
| `trim`, `trim_start`, `trim_end` (`_view` variants) | Owned `str` (or borrowed `view str`) |
| `split(sep)` / `split_views(sep)` / `lines()` | `Vec<str>` / `Vec<view str>` / `Vec<str>` |
| `starts_with`, `ends_with`, `contains`, `is_empty`, `find` | Read-only (`find` fails `NotFound`) |
| `std.text.show(x)` / `std.Show.show(x, mut s)` | New `str` / append directly |
| `s[a..b]` | Borrows; traps `utf8_boundary` if mid-scalar |

:::tip Reuse a buffer in loops
In formatting loops, allocate one `std.text.with_capacity(n)`, push with `push_u64`/`push_i64`, write it out, then call `clear()`.
:::

:::exercise Format an order line
Define `@derive(Eq, Show) struct Line { sku: str, price: i64 }` and `fn describe(line: Line, qty: u64) -> str` returning `SKU xQTY = TOTAL` using `push`, `push_u64`, and `push_i64`. Test both `describe` and `"$line"`.

:::answer Order line solution
```blood
namespace order_demo

@derive(Eq, Show)
struct Line { sku: str, price: i64 }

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

## Next

Continue with [Control flow: if, match, and loops](control-flow.html), [Functions, methods, and closures](functions-methods-closures.html), or [Capstone: Build a command-line app](capstone-cli.html).
