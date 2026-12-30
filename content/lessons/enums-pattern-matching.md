Enums represent one of several variants, and `match` handles every case exhaustively.

## Declaring and constructing variants

```blood
@derive(Copy, Eq, Show)
enum Shape {
    Pt(i64, i64)
    Rect { w: u64, h: u64 }
    Empty
}

let a = Shape.Pt(3, 4)
let b: Shape = .Pt(3, 4)           // leading dot when type is known
let c = Shape.Rect { w: 2, h: 3 }
let d = Shape.Empty
```

| Variant kind | Declaration | Construction |
| --- | --- | --- |
| Unit | `Empty` | `.Empty` or `Shape.Empty` |
| Tuple | `Pt(i64, i64)` | `.Pt(3, 4)` or `Shape.Pt(3, 4)` |
| Single named field | `Busy { job: str }` | `.Busy("indexing")` (positional preferred) or `.Busy { job: "indexing" }` |
| Multi named field | `Rect { w: u64, h: u64 }` | `.Rect { w: 2, h: 3 }` |

- Bare `Some(x)`, `None`, `Ok(x)`, and `Err(e)` fail in expressions (`unbound_name`). Use `.Some(x)` when the type is known, or `Option<u64>.None` when nothing fixes it.
- Variant fields can have defaults; omit them with `Mode.Write { }`.
- Derived `Show` includes the enum name: `Shape.Empty`, `Shape.Rect { w: 2, h: 3 }`, `Status.Busy { job: indexing }`, `Option.Some { value: ... }`.

## Exhaustive `match`, guards, and nested patterns

```blood
match level {
    .Low => 1 + bonus,
    .Mid if bonus > 5 => 10,
    .Mid => 5,
    .High => 100,
}

match (a, b) {
    (.Some(x), .Some(y)) => x + y,
    _ => 0,
}

match word {
    "fn" | "let" | "mut" => true,
    _ => false,
}
```

- Every case must be covered (`non_exhaustive_match` if missing, `unreachable_match_arm` if shadowed).
- Guards (`if cond`) must be pure and read-only (`invalid_pattern_guard` for mutation, moves, `defer`, `fail`, or `needs`).
- Range patterns (`10..=20`) and slice patterns (`[a, ..rest]`) are not supported; use guards like `x if x >= 10 && x <= 20`.
- Matching recursive enums by value can copy payloads; use `match move`, `Box`, or an index arena for deep lists. See [Linear types, Box, and Shared](linear-types-box-shared.html).

## Struct patterns and destructuring

```blood
let Point { x, y: py } = p       // rename y to py
let Style { bold, .. } = style   // ignore remaining fields

match shape {
    .Circle { r } if r == 0 => "empty",
    .Rect { w, h: _ } if w > 10 => "wide $w",
    .Rect { .. } => "rect",
    _ => "other",
}
```

- Struct patterns are irrefutable, so `let` and `for` need no `else`.
- Refutable patterns (enum variants) use `if x is .Some(v)` or `let .Some(v) = x else { return ... }`.
- `is` does not support tuple patterns. Keep `is` on the left of `&&`, and parenthesize with `??`: `(v ?? .None) is .Some(_)`.

## `Option` and `Result`

`Option<T>` (`Some { value: T }`, `None`) and `Result<T, E>` (`Ok { value: T }`, `Err { error: E }`) are prelude enums. Use positional `.Some(v)`, `.Ok(v)`, `.Err(e)`.

```blood
fn double_or_zero(o: Option<u64>) -> u64 {
    let .Some(v) = o else { return 0 }
    v * 2
}

match res {
    .Ok(v) => "ok $v",
    .Err(e) => "err $e",
}
```

- Use `.is_some()`, `.is_none()`, `.is_ok()`, and `.is_err()` for read-only checks.
- For functions that fail, prefer `fails { SomeError }` and `fail`; keep `Result` for values stored as data. See [Option, Result, and fallible values](option-result.html) and [Error handling](error-handling.html).

:::tip Prefer `is` and `let ... else` for one shape
Use `if x is .Some(v)` for a single check and `let .Some(v) = x else { return ... }` to unwrap early. Save `match` for handling multiple variants.
:::

:::exercise Model a tiny command enum
Define `enum Command { Quit, Move(i64, i64), Say { text: str }, Repeat { times: u64 = 1 } }` with `@derive(Eq, Show)` and `fn run(c: Command) -> str`. Test every variant, including `Command.Repeat { }`.

:::answer Show the code
```blood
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
    assert run(Command.Repeat { }) == "repeat 1"
}
```
:::
:::

## What comes next

Continue with [Option, Result, and fallible values](option-result.html) or revisit [Structs, defaults, and update syntax](structs-defaults-update.html). See the [JSON API capstone](capstone-json-api.html) for enums in a full service.
