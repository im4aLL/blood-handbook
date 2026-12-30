Enums model values that are one of several alternatives, and `match` is how you take them apart without forgetting a case. This lesson covers unit, tuple, and named-field variants, the rules for constructing and matching them, exhaustive `match` with guards, tuple and nested patterns, struct patterns with `..`, string matching with `|`, `if x is pattern`, and `let ... else`. It finishes with the standard `Option` and `Result` shapes, which are ordinary enums with a few conventions.

By the end you will know when to write `Shape.Pt(3, 4)` and when the leading-dot `.Pt(3, 4)` form is available, why `.Some(v)` and `.Ok(v)` take their one named field positionally, which pattern forms the checker accepts, and how to keep a match exhaustive without a tangle of wildcards.

## Enums and variant construction

An enum declares its variants with the enum name and `UpperCamel` variant names. A variant is a unit value, a tuple variant, or a named-field variant, and variant fields may have defaults just like struct fields.

- A tuple variant declares fields in parentheses: `Pt(i64, i64)`. Build it as `Shape.Pt(3, 4)`, or as `.Pt(3, 4)` when the expected type is already known.
- A multi-field named variant keeps braces: `Rect { w: u64, h: u64 }`, built as `Shape.Rect { w: 2, h: 3 }` or `.Rect { w: 2, h: 3 }`.
- A unit variant takes no parentheses or braces: `.Empty`, `Shape.Empty`, `Option.None`.
- A sole named field sits at position 0. `Some { value: T }` therefore builds as `.Some(x)` or `Option.Some(x)`, and `Ok { value: T }` / `Err { error: E }` build as `.Ok(v)` and `.Err(e)`. `Status.Paid { at: u64 }` likewise accepts `Status.Paid(ts)` and `.Paid(ts)`. The named form `.Some { value: x }` still compiles and is equivalent, but the positional form is preferred. `Event.Tick { seq: u64 }` follows the same rule and builds as `Event.Tick(1)`.

In expressions, bare `Some(x)`, `None`, `Ok(x)`, and `Err(e)` are refused with `unbound_name`; write the leading dot when the expected type is known or the enum name when it is not (`Option<u64>.None` when nothing fixes the type). In `match`, `is`, and `let ... else` patterns, the leading-dot form, qualified form, and bare form all work; new code should prefer the leading-dot form.

A variant's defaulted fields can be left out when you construct it: `Mode.Write { }` builds a variant whose budget defaults to `0`. `@derive(Copy, Eq, Show)` works on enums when every payload supports it. Derived `Show` includes the type name: a unit variant prints as `Status.Idle`, a named-field variant as `Status.Busy { job: indexing }`, and tuple-variant fields print by position as `Shape.Pt { 0: 3, 1: 4 }`. `Option` and `Result` also show as `Option.Some { value: ... }`, `Option.None`, `Result.Ok { value: ... }`, and `Result.Err { error: ... }`.

```blood title="src/enums.blood"
namespace enums_demo

@derive(Copy, Eq, Show)
enum Shape {
    Pt(i64, i64)
    Rect { w: u64, h: u64 }
    Empty
}

@derive(Eq, Show)
enum Status {
    Idle
    Busy { job: str }
}

test "unit, tuple, and named-field variants" {
    let a = Shape.Pt(3, 4)
    let b: Shape = .Pt(3, 4)
    let c = Shape.Rect { w: 2, h: 3 }
    let d = Shape.Empty
    assert a == b && a != c && a != d
    assert "$d" == "Shape.Empty"
    assert "$c" == "Shape.Rect { w: 2, h: 3 }"

    let s = Status.Busy("indexing")
    let t: Status = .Busy("indexing")
    assert s == t
    assert "$s" == "Status.Busy { job: indexing }"
}
```

## Exhaustive match, guards, and nested patterns

A `match` must cover every case. For an enum that means every variant, or a final `_` arm that accepts the rest; for integers, booleans, and strings it means every relevant literal or `_`. A missing case is `non_exhaustive_match`, and an arm that an earlier arm already covers is `unreachable_match_arm`. Arms are tried top to bottom, so put the specific or guarded arms first and the fallback last.

Guards attach a read-only condition: `pattern if cond => value`. A guard may read bindings and parameters and call total read-only helpers, but it cannot assign, mutate, move, `defer`, `fail`, or call a function with `needs`; doing so is `invalid_pattern_guard`. Put the effect in the arm body instead.

Patterns compose. You can match literals and constants, bind the whole value with a name, ignore a value with `_`, match tuples, nest enum patterns inside each other, and join alternatives with `|` when their bindings agree. `match` can take a tuple scrutinee, which is how you branch on two optional values at once: `match (a, b) { (.Some(x), .Some(y)) => x + y, _ => 0 }`. `is` cannot take a tuple pattern; keep tuple logic in `match`.

Two pattern categories are deliberately absent: range patterns such as `10..=20` and slice or array patterns such as `[first, ..rest]`. Use a guard (`x if x >= 10 && x <= 20`) or an `if` on the contents instead. `match` and guards also work on `str`: literal arms with `|` make small command and keyword tables compact, and plain `==` handles a one-off comparison.

`match` on recursive enums can copy or deep-clone payloads when it matches by value; `match move` avoids copying owned payloads, but repeated moves of implicit recursive tails can still cost quadratic time. Use `Box` or an index arena for long lists, as [Linear types, Box, and Shared](linear-types-box-shared.html) describes.

```blood title="src/match_rules.blood"
namespace match_enum_demo

@derive(Copy, Eq)
enum Level { Low, Mid, High }

fn score(level: Level, bonus: u64) -> u64 {
    match level {
        .Low => 1 + bonus,
        .Mid if bonus > 5 => 10,
        .Mid => 5,
        .High => 100,
    }
}

fn both(a: Option<u64>, b: Option<u64>) -> u64 {
    match (a, b) {
        (.Some(x), .Some(y)) => x + y,
        _ => 0,
    }
}

fn nested(o: Option<Option<u64>>) -> u64 {
    match o {
        .Some(.Some(v)) => v,
        .Some(.None) => 0,
        .None => 0,
    }
}

fn keyword(word: str) -> bool {
    match word {
        "fn" | "let" | "mut" => true,
        _ => false,
    }
}

fn bucket(n: i64) -> str {
    match n {
        x if x >= 10 && x <= 20 => "mid",
        x if x < 10 => "low",
        _ => "high",
    }
}

test "exhaustive match, guards, tuples, nesting, and strings" {
    assert score(.Low, 2) == 3
    assert score(.Mid, 6) == 10 && score(.Mid, 2) == 5
    assert score(.High, 0) == 100
    assert both(.Some(1), .Some(2)) == 3
    assert both(.Some(1), .None) == 0
    assert nested(.Some(.Some(7))) == 7
    assert nested(.Some(.None)) == 0 && nested(.None) == 0
    assert keyword("let") && keyword("mut") && !keyword("while")
    assert bucket(15) == "mid" && bucket(3) == "low" && bucket(99) == "high"
}
```

:::trap Guards are read-only, and there are no range or slice patterns
A guard like `.Mid if bump(mut level) => ...` is not allowed when `bump` mutates, fails, or needs a service; the checker reports `invalid_pattern_guard`. Compute the condition before the match or move the effect into the arm body. Likewise, `10..=20 => ...` and `[a, b] => ...` are not Blood patterns; use `x if x >= 10 && x <= 20` and match on elements with indexing or a guard.
:::

## Struct patterns, rest patterns, and destructuring

Struct patterns match fields by name in any pattern position. Shorthand `{ x, y }` binds locals with the field names; `{ x: px }` renames; `{ x: _ }` ignores a field; and `{ x, .. }` ignores every remaining field. Nested struct patterns work the same way: `.Rect { w, h: _ }` and `Outer { p: Point { x, y }, tag }` both bind the fields you name. Struct patterns are irrefutable, so `let Point { x, y } = p` and `for Point { x, y } in points` need no fallback.

Refutable patterns, such as enum variants, need a branch or an `else`. `if x is .Some(v)` is the shortest single-case test; `let .Some(v) = x else { ... }` is the shortest binding when the rest of the function expects the value to be present. The `else` block must diverge with `return`, `break`, `continue`, or `fail`. `is` accepts variants, literals, nested patterns, and `|` alternatives, but not tuple patterns; it binds payloads for the true branch. Remember the `is` caveats: keep `is` on the left of `&&` when the binding is used in the rest of the condition, and parenthesize when `??` is involved because `is` binds tighter than `??`.

```blood title="src/patterns.blood"
namespace patterns_demo

@derive(Copy, Eq)
struct Point { x: i64, y: i64 }

@derive(Copy, Eq)
enum Shape { Circle { r: u64 }, Rect { w: u64, h: u64 }, Empty }

@derive(Copy, Eq)
struct Style {
    color: u32
    bold: bool = false
    size: u32 = 12
}

fn describe(s: Shape) -> str {
    match s {
        .Circle { r } if r == 0 => "empty circle",
        .Circle { r } => "circle $r",
        .Rect { w, h: _ } if w > 10 => "wide $w",
        .Rect { .. } => "rect",
        .Empty => "empty",
    }
}

fn is_bold(st: Style) -> bool {
    let Style { bold, .. } = st
    bold
}

test "struct patterns with rename, wildcard, and rest" {
    let p = Point { x: 3, y: 4 }
    let Point { x, y: py } = p
    assert x == 3 && py == 4

    assert describe(.Circle { r: 0 }) == "empty circle"
    assert describe(.Circle { r: 2 }) == "circle 2"
    assert describe(.Rect { w: 20, h: 1 }) == "wide 20"
    assert describe(.Rect { w: 2, h: 1 }) == "rect"
    assert describe(.Empty) == "empty"

    let st = Style { color: 1, bold: true }
    assert is_bold(st)

    let points: [Point; 2] = [Point { x: 1, y: 2 }, Point { x: 3, y: 4 }]
    let sum: i64 = 0
    for Point { x, y } in points {
        sum += x + y
    }
    assert sum == 10
}
```

## Option, Result, and let-else

`Option<T>` and `Result<T, E>` are enums in the prelude. `Option` has `None` and `Some { value: T }`; `Result` has `Ok { value: T }` and `Err { error: E }`. Because each named variant has one field, it sits at position 0: construct `.Some(x)`, `Option.Some(x)`, `.Ok(v)`, `Result.Ok(v)`, `.Err(e)`, and `Result.Err(e)`. Unit `.None` needs no payload. Prefer `.Some(v)` and `.Ok(v)` over `.Some { value: v }`; both compile, but the positional form matches the idiom and the standard library's own signatures.

Pattern matching is the primary way to consume them. A `match` on `Option` covers `.Some` and `.None`; a `match` on `Result` covers `.Ok` and `.Err`; a pattern can also check a literal inside `.Some(0)` or nest `.Some(.Ok(v))`. For a boolean test, `is_some()`, `is_none()`, `is_ok()`, and `is_err()` read without moving. `if o is .Some(v)` and `let .Some(v) = o else { ... }` handle expected shapes without a full match. `?` propagates `.None` or `.Err(e)` early and `??` supplies a default; both are covered with `catch`, combinators, and error conversion in [Option, Result, and fallible values](option-result.html) and [Error handling with ?, ??, catch, and try](error-handling.html).

A function that fails normally declares `fails { SomeError }` and uses `fail`, rather than returning a `Result`; `Result` is for values you keep as data, such as a job outcome in a list. `Option` is for absence that is normal, such as a missing key or a non-matching element.

```blood title="src/option_result.blood"
namespace option_demo

fn describe(o: Option<u64>) -> str {
    match o {
        .Some(0) => "zero",
        .Some(v) => "some $v",
        .None => "none",
    }
}

fn double_or_zero(o: Option<u64>) -> u64 {
    let .Some(v) = o else { return 0 }
    v * 2
}

fn result_text(r: Result<u64, str>) -> str {
    match r {
        .Ok(v) => "ok $v",
        .Err(e) => "err $e",
    }
}

fn nested_ok(o: Option<Result<u64, str>>) -> u64 {
    match o {
        .Some(.Ok(v)) => v,
        _ => 0,
    }
}

test "Option and Result patterns" {
    assert describe(.Some(0)) == "zero"
    assert describe(.Some(7)) == "some 7"
    assert describe(.None) == "none"
    assert double_or_zero(.Some(4)) == 8
    assert double_or_zero(.None) == 0

    let ok: Result<u64, str> = Result.Ok(3)
    let err: Result<u64, str> = .Err("bad")
    assert ok.is_ok() && !ok.is_err()
    assert err.is_err() && !err.is_ok()
    assert result_text(ok) == "ok 3"
    assert result_text(err) == "err bad"
    assert nested_ok(.Some(.Ok(5))) == 5
    assert nested_ok(.Some(.Err("x"))) == 0
}
```

:::tip Prefer is and let else for one shape
Four arms to unwrap `Option` or `Result` is noise when only one shape is expected. Prefer `if x is .Some(v) { ... }` for a true branch and `let .Some(v) = x else { return ... }` when the function cannot continue without the payload. Keep `match` for the places that genuinely handle every alternative, such as the `describe` and `result_text` functions above.
:::

:::exercise Model a tiny command language
Define `enum Command { Quit, Move(i64, i64), Say { text: str }, Repeat { times: u64 = 1 } }` with `@derive(Eq, Show)`, and `fn run(c: Command) -> str` that matches exhaustively: `.Quit` gives `"bye"`, `.Move(dx, dy)` gives `"move $dx,$dy"`, `.Say { text }` gives `"say $text"`, and `.Repeat { times }` gives `"repeat $times"`. Test each variant, including a construction that uses the default `times` value.

:::answer Command solution
```blood
namespace command_demo

@derive(Eq, Show)
enum Command {
    Quit
    Move(i64, i64)
    Say { text: str }
    Repeat { times: u64 = 1 }
}

fn run(c: Command) -> str {
    match c {
        .Quit => "bye",
        .Move(dx, dy) => "move $dx,$dy",
        .Say { text } => "say $text",
        .Repeat { times } => "repeat $times",
    }
}

test "commands" {
    assert run(.Quit) == "bye"
    assert run(.Move(2, -1)) == "move 2,-1"
    assert run(.Say { text: "hi" }) == "say hi"
    assert run(.Repeat { times: 3 }) == "repeat 3"
    assert run(Command.Repeat { }) == "repeat 1"
}
```
:::
:::

## What comes next

You now have the full matching toolbox: variants, exhaustive `match`, guards, nested and struct patterns, and `let ... else`. Continue with [Option, Result, and fallible values](option-result.html) to work with absence and failures through `?`, `??`, `catch`, and combinators, and revisit [Structs, defaults, and update syntax](structs-defaults-update.html) when you need to package the payloads your variants carry. For an end-to-end application of enums and patterns, see the [Capstone: Build a JSON API and web service](capstone-json-api.html).
