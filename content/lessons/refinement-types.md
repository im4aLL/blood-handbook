A refinement type attaches a pure, total `where` law to a base type: `type Percent = u64 where self <= 100`. Values keep their base representation, while the checker proves literals and guarded paths or points you to `T(x)` or `T.check(x)`.

## Declaring a refinement type

```blood
pub type Percent = u64 where self <= 100
pub type Month = u8 where self >= 1 && self <= 12
pub type NonEmpty = str where self.len > 0u64
pub type NonEmptyVec = Vec<u64> where self.len() > 0u64
pub type Small = Percent where self <= 50    // stacked; construct Percent first
```

- `self` names the candidate value. Out-of-range literals like `let p: Percent = 101` or `Percent(101)` fail at compile time with `contract_violation_static`.
- Guards prove values on that branch; unguarded values fail with `type_mismatch` naming the allowed range and suggesting a guard, `T(x)`, or `T.check(x)`.

```blood
pub fn clamp_percent(n: u64) -> Percent {
    if n <= 100 { n } else { 100 }         // proved inside the guard
}
```

## Constructing and validating at runtime

```blood
pub fn parse_percent(n: u64) -> Option<Percent> {
    Percent.check(n)                       // .Some(50) for 50, .None for 101
}

let p: Percent = Percent(n)                // checks once; traps if n > 100
let safe = Percent.check(n) ?? Percent(0)  // fallback must also satisfy the rule
```

| Constructor | Behavior | Use when |
|---|---|---|
| `T.check(x)` | Returns `Option<T>` | Parsing untrusted input, config, or requests. |
| `T(x)` | Checks once and traps if false | Invariant is already established; failure is a bug. |

- Refined `str` currently has only the trapping constructor `NonEmpty(s)`. `NonEmpty.check(s)` fails with `unsupported_type`, so check `s.len > 0` first.
- Traps stop the process and skip `defer`/`errdefer` cleanup.

:::trap Static literals vs runtime traps
`Percent(101)` is a compile error (`contract_violation_static`). Only a runtime value `Percent(n)` traps when the rule fails.
:::

## Fields, parameters, and match

```blood
pub struct Booking {
    pub month: Month,
    pub discount: Percent,
}

let booking = Booking { month: Month(4), discount: Percent(25) }
let m: u8 = booking.month                  // 4 (projects back to base type)
let p: Percent = booking.discount
let n: u64 = p.to_u64()                    // 25 (base numeric methods stay available)
```

Finite domains enable exhaustive `match` without a wildcard:

```blood
pub type Bit = u8 where self <= 1

pub fn bit_word(b: Bit) -> str {
    match b {
        0 => "off",
        1 => "on",
    }
}
// Arm `2 => ...` fails with unreachable_match_arm
```

- `match` arms returning a refined type are proved individually (`match o { .Some(p) => p, .None => 0 }`).
- Guard facts stay local to their branch and are invalidated by mutation.

## Practical examples

```blood
pub type Port = u16 where self >= 1
let port = Port.check(8080)                // .Some(Port(8080)); Port.check(0) is .None
let default_port: Port = Port(80)

pub type NonEmpty = str where self.len > 0u64
fn use_name(s: str) -> Option<NonEmpty> {
    if s.len > 0 { .Some(NonEmpty(s)) } else { .None }
}
```

- Validate once at the boundary with `T.check(x)` (or a guard for `str`), then pass the refined type inward.

## Limits of where clauses

The law must be pure and total, or the checker reports `totality_violation`.

| Allowed in `where` | Refused in `where` |
|---|---|
| `self`, fields, lossless base methods, constants | Assignment, mutation, moves, `fail` |
| Pure total helper functions | Calls with `needs`, recursion, capturing closures |
| Counted `for` loops | Unbounded loops, narrowing/sign-widening casts |

- The static prover handles literals, constants, path guards, match/catch guards, and field ranges. It does not prove arbitrary arithmetic or calls on runtime inputs.
- Stacked refinements do not re-prove the base law from a raw value.
- Contradictory guards (`x <= 3 && x >= 5`) prove vacuously.
- `where` builds refined values; `requires`/`ensures` check function arguments and results (not allowed on trait/impl methods).

:::note Standard library refinements
`std.text.Char` (a `u32` excluding surrogates and values past `U+10FFFF`) and `std.text.Ascii` (a `u8` below 128) use the same `T.check(v) -> Option<T>` pattern.
:::

:::exercise Validate a port
Define `pub type Port = u16 where self >= 1`, write `pub fn parse_port(n: u16) -> Option<Port>` using `Port.check(n)`, and test `0` (`.None`), `80` (`.Some`), and `8080` (base value `8080u16`).

:::answer
```blood
pub type Port = u16 where self >= 1

pub fn parse_port(n: u16) -> Option<Port> {
    Port.check(n)
}

test "port validation" {
    assert parse_port(0) is .None
    assert parse_port(80) is .Some(_)
    let .Some(p) = parse_port(8080) else { assert false; return }
    let value: u16 = p
    assert value == 8080u16
}
```

`Port.check(n)` returns `.None` for `0` and `.Some(Port)` for `1..=65535`. Projecting `p` to `u16` compares against the base value.
:::
:::

## What comes next

Next: [Ownership and borrowing](ownership-borrowing.html). See also [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html) and [Option, Result, and fallible values](option-result.html).
