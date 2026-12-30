A refinement type constrains a base type with a `where` rule: `type Percent = u64 where self <= 100` names a `u64` that is never above 100. Refined values keep the base representation, so passing them around and using base operations stay cheap, but every value that enters a refined type must satisfy the rule. The checker proves the rule for literals and for values guarded on their path; where it cannot prove the rule, it names the fix: the trapping constructor `T(x)` or the checked constructor `T.check(x)`. This lesson covers declaration, construction, runtime validation, fields and parameters, matching, practical examples such as `Month` and `Port`, and the limits of `where` laws.

## Declaring a refinement type

A refinement type is a `type` alias with a trailing `where` clause. The keyword `self` stands for the candidate value, and the law must be a pure, total `bool` expression over it. The base can be an integer, `str`, `Vec<T>`, another named type, and so on:

```blood
pub type Percent = u64 where self <= 100
pub type Month = u8 where self >= 1 && self <= 12
pub type NonEmpty = str where self.len > 0u64
pub type NonEmptyVec = Vec<u64> where self.len() > 0u64
```

Rules can be stacked by naming an earlier refined type as the base, such as `pub type Small = Percent where self <= 50`. The checker does not prove a stacked base rule from the root value; construct the base refined value first, then narrow it. Laws can use base methods and fields (`self.to_u64()`, `self.len`, `self.x`), calls to pure total helper functions, and counted loops only when needed.

A literal that breaks the law is rejected at compile time with `contract_violation_static`. `let p: Percent = 101` does not wait for runtime, and neither does `Percent(101)`. A literal inside the range, such as `Percent(20)` or a `Month` default field of `3`, is accepted and the checker records the proof.

Guards prove values whose runtime origin is known to satisfy the rule on that branch. The checker names the guard shape it can use when a value is unproved:

```blood
/// The checker proves `n` meets the rule inside the guard.
pub fn clamp_percent(n: u64) -> Percent {
    if n <= 100 { n } else { 100 }
}
```

If a function returns `Percent` from an unguarded `n: u64`, the `type_mismatch` diagnostic reports the allowed range `0..=100` and suggests `if v <= 100 { .. }` along with `app.Percent(x)` and `app.Percent.check(x)`. The simplified form `if v <= 100 { .. }` is the practical pattern for clamping and validation builders.

## Constructing and validating at runtime

Two constructors are derived for a refinement type over an integer base:

- `Percent(n)` checks `n` once and traps if the rule is false. Use it when an inner invariant has already been established and a broken value is a bug, not user input.
- `Percent.check(n)` returns `Option<Percent>`: `.Some(v)` when the rule holds, `.None` when it fails. Use it for parsed input, configuration, and request data where rejecting the value is a normal branch.

```blood
/// Validates untrusted input without trapping.
pub fn parse_percent(n: u64) -> Option<Percent> {
    Percent.check(n)
}
```

The checked form needs the base to support `Option` construction. A refined `str` currently has only the trapping form `NonEmpty(s)`; `NonEmpty.check(s)` is refused with `unsupported_type` because a check would have to move borrowed bytes into `Some`. For a string rule, validate the predicate first or construct with `NonEmpty(s)` when the text is already known to be non-empty.

Trapping constructors are a real runtime stop, not a failure. They evaluate the input once and check the law; a false rule traps, and traps skip `defer`/`errdefer` cleanup. That distinction is why the checked `Option` form is the right default at the boundary of a function, while `T(x)` belongs inside code that has already proved the invariant.

:::trap Static literals and runtime traps are different
`Percent(101)` is refused by the compiler as `contract_violation_static`, so you will not see it trap. `Percent(n)` traps only when `n` comes from runtime input and the rule is false. Keep the error types separate in your head: a literal bug is a compile error, an unvalidated runtime value is a trap unless you use `Percent.check(n)`.
:::

## Refined fields, parameters, and match

Refined types compose through ordinary types. A struct field of type `Month` carries the rule into every construction of that struct, and a function parameter of type `Percent` tells callers that the rule must already hold:

```blood
namespace demo.limits

/// A percentage from 0 through 100.
pub type Percent = u64 where self <= 100

/// A calendar month from 1 through 12.
pub type Month = u8 where self >= 1 && self <= 12

/// A non-empty string; the string rule has only the trapping constructor.
pub type NonEmpty = str where self.len > 0u64

pub struct Booking {
    pub month: Month,
    pub discount: Percent
}

/// The guard gives the checker the proof it needs for the refined return.
pub fn clamp_percent(n: u64) -> Percent {
    if n <= 100 { n } else { 100 }
}

/// Runtime validation returns an Option instead of trapping.
pub fn parse_percent(n: u64) -> Option<Percent> {
    Percent.check(n)
}

/// The parameter already satisfies the Month rule.
pub fn month_number(m: Month) -> u8 {
    m
}

test "percent and month rules" {
    let low: u64 = clamp_percent(40)
    assert low == 40
    let high: u64 = clamp_percent(400)
    assert high == 100
    assert parse_percent(101) is .None
    assert parse_percent(0) is .Some(_)
    let .Some(p) = parse_percent(50) else { assert false; return }
    let value: u64 = p
    assert value == 50

    let m: Month = Month(3)
    assert month_number(m) == 3
    assert Month.check(0) is .None
    assert Month.check(12) is .Some(_)

    let booking = Booking { month: Month(4), discount: Percent(25) }
    let booked_month: u8 = booking.month
    assert booked_month == 4
}
```

Refined values project back to their base type when needed (`let value: u64 = p`), and base numeric methods remain available (`p.to_u64()`). That keeps APIs interoperable: a function taking `Percent` can pass it to a `u64` parameter, while a function returning `Percent` enforces the invariant at its boundary.

`match` interacts with refinements in two useful ways. First, arms that produce a refined type are checked against the expected type like an `if` guard, so `match o { .Some(p) => p, .None => 0 }` returning `Percent` works in either arm order because `0` is a proved literal and `p` is already refined. Second, when a rule gives a small finite domain, the compiler can treat matching on it as exhaustive and reject out-of-range arms as unreachable. This fragment over a two-value domain needs no wildcard:

```blood
pub type Bit = u8 where self <= 1

pub fn bit_word(b: Bit) -> str {
    match b {
        0 => "off",
        1 => "on",
    }
}
```

Out-of-domain literal arms such as `2` for `Bit` are rejected as `unreachable_match_arm`; a wildcard or guard over an integral range only proves values on the branch it guards. Guard facts do not leak to unguarded sibling arms or to code after the match, and mutating a local invalidates a proof that was deferred across that mutation.

## Practical examples: Month, Port, NonEmpty

`Month` is the canonical bounded small integer: a calendar month is 1 through 12, and the site's refinements exhibit checks that same range at runtime while a `where` type moves the rule into the type. The refined version replaces repeated `if month >= 1 && month <= 12` checks with one boundary check through `Month.check(n)` or a proved literal.

`Port` is a positive 16-bit number. The type is `pub type Port = u16 where self >= 1`; `Port.check(n)` rejects `0`, and `Port(80)` or a literal field default `Port = Port(80)` is accepted after the literal proof. Parse configuration text into the base `u16`, then call `Port.check(value)` before passing it into code that expects a valid port.

`NonEmpty` for text uses `self.len > 0u64`. Because string refinement has only the trapping constructor, a boundary function should check `s.len > 0` before calling `NonEmpty(s)` or keep the plain `str` and test the rule where it matters. `NonEmptyVec` shows the same law over a container: `self.len() > 0u64` uses the `Vec` method, and a `Vec<u64>` value flows into the refined parameter only when the checker sees the length guard or the trapping constructor is reached after validating the length.

Both `Month.check(n)` and `Percent.check(n)` return an `Option` you match with `let .Some(...) else`, check with `is`, or default with `??` only when the fallback itself satisfies the rule, as in `Month.check(n) ?? Month(1)`. Never replace a failed check with an unchecked base value where the refined type is expected; validate at the boundary and let the refined parameter carry the proof inward.

## Limits of where clauses

`where` is a runtime-checked type rule with a narrow static prover, not a general proof system. The law itself must be pure and total; the checker reports `totality_violation` when it cannot show the predicate always terminates and returns a `bool`. In practice:

- The law may read `self`, fields, lossless base methods, constants, pure total helper functions, and counted `for` loops.
- It may not assign, mutate, move, `fail`, call a function with `needs`, recurse, use a capturing closure, or run an unbounded loop.
- Narrowing or sign-widening casts in a law are refused for totality; write the law in the base width instead.
- The prover handles literals, named constants, path guards such as `if n <= 100 { .. }`, match and catch arm guards, and range facts on fields. Pure helper predicates such as `is_even(self)` are allowed and can prove literal or already-refined arms, but the prover does not prove arbitrary arithmetic results, arbitrary calls on runtime input, or facts across mutation.
- Guard facts are local to their branch. They do not apply in sibling arms or after the match, and a mutated local invalidates a deferred proof.
- A stacked refinement (`type Small = Percent where self <= 50`) does not re-prove the root rule from a raw value; construct the base refined value first.
- A contradictory guard such as `x <= 3 && x >= 5` proves its branch vacuously, because no value satisfies it; that is not a way to make an unguarded path prove.

When a value cannot be proved in place, the diagnostic names the guard to add or the constructor to call. Use `T.check(x)` at untrusted boundaries and `T(x)` where the invariant is already established. `where` rules are separate from `requires` and `ensures` clauses on functions; contracts are also runtime checks, but they validate arguments and results rather than constructing a refined value, and trait/impl methods cannot carry contracts.

:::note Refinements and the standard library
The standard library uses the same mechanism for `std.text.Char` (a `u32` excluding surrogates and values past `U+10FFFF`) and `std.text.Ascii` (a `u8` below 128). Those types demonstrate why `T.check(v)` returns `Option<T>`: matching `.Some(c)` gives you a value whose invariant the rest of the code can trust, and `let .Some(c) = ... else { return .None }` turns a failed check into an early exit.
:::

:::exercise Validate a port
Define `pub type Port = u16 where self >= 1`, write `pub fn parse_port(n: u16) -> Option<Port>` using `Port.check(n)`, and test that `0` is rejected, `80` is accepted, and `8080` returns `.Some(p)` where the base value is `8080`.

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

`Port.check(n)` returns `.None` for `0` and `.Some(Port)` for a value in `1..=65535`. Binding `let .Some(p)` with `else` keeps the test total, and projecting `p` to `u16` compares against the expected base value.
:::
:::

## What comes next

Next, [Ownership and borrowing](ownership-borrowing.html) starts the memory half of the curriculum, where views, moves, and parameter conventions decide how values flow through the APIs you just refined. For the broader diagnostic picture around traps and failures, read [Diagnostics, traps, and gotchas](diagnostics-traps-gotchas.html). To see refined values combined with fallible control flow, revisit [Option, Result, and fallible values](option-result.html).
