Structs group named fields with defaults, ownership rules, and methods.

## Declaring structs and defaults

```blood
@derive(Eq, Show)
struct Config {
    host: str
    port: u64 = 8080
    debug: bool = false
}

let cfg = Config { host: "localhost" }              // port: 8080, debug: false
let port: u64 = 3000
let dev = Config { host: "localhost", port, debug: true } // shorthand for port: port
```

- Separate fields with commas or newlines. If every field has a default, `Config {}` works.
- Missing required fields fail with `missing_struct_field`; unknown fields fail with `extra_struct_field`.
- Use `.{ port: 3000 }` when the expected type is already known (such as labeled calls or typed returns).
- A struct can act as an options parameter: `list("ab", offset: 5)` fills a `paging: Paging` parameter with defaults for omitted fields. See [Functions, methods, and closures](functions-methods-closures.html).

## Common derives

```blood
@derive(Copy, Eq, Show)
struct Point {
    x: i64
    y: i64 = 0
}

let p = Point { x: 3 }
let text = "$p"   // "Point { x: 3, y: 0 }"
```

| Derive | What it gives you |
| --- | --- |
| `Copy` | Bitwise copy on assign/call (only when all fields are `Copy`) |
| `Eq` | `==` and `!=` field comparison |
| `Show` | String interpolation (`"$p"`) and `std.text.show` |

Types holding `str`, `Vec`, `Box`, or `Map` cannot derive `Copy` (`invalid_copy`); they move on assign and use `.clone()` to copy. Never derive `Clone` or write `impl std.Clone`; see [Clones and the clone ladder](clones-clone-ladder.html).

## Update syntax (`..base`)

```blood
@derive(Copy, Eq)
struct Retry {
    attempts: u64 = 3
    delay_ms: u64 = 100
}

let base = Retry { attempts: 5 }
let fast = Retry { delay_ms: 20, ..base }  // attempts: 5, delay_ms: 20
// base is still usable because Retry is Copy
```

For non-`Copy` structs, `..old` moves omitted non-`Copy` fields out of `old`:

```blood
struct User {
    id: u64
    name: str
}

let old = User { id: 1, name: "ada" }
let renamed = User { id: 2, ..old }   // moves name out of old
// old.name is now moved; use old.clone() first if you need both
```

- Write `..move old` if you want the move visible at the call site.
- A `view` cannot be used as an update base (`type_mismatch`).
- Generic type arguments are inferred from the base (`Pair { a: 1, ..base }`).

## Methods and private fields

Methods are free functions in the same namespace whose first parameter is the struct type.

```blood
pub struct Account {
    pub owner: str
    priv cents: u64 = 0
}

pub fn Account.new(move owner: str) -> Account {
    Account { owner }
}

pub fn Account.balance(a: Account) -> u64 {
    a.cents
}

pub fn Account.deposit(mut a: Account, amount: u64) {
    a.cents += amount
}

let acc = Account.new("ada")
acc.deposit(250)             // dot call supplies mut automatically
let bal = acc.balance()      // 250
```

- Use `pub` and `priv` explicitly on new code (bare fields currently parse as public).
- `priv` fields can be read inside the same package, but writing, constructing, updating, or destructuring them outside their namespace fails with `sealed_field_write`.
- `priv fn Type.f` is only visible in its own file. See [Files, namespaces, and visibility](files-namespaces-visibility.html).
- Nested structs work with dotted paths: `customer.address.city` and `rows[i].n = 5`.
- Constructors conventionally use `Type.new`, `Type.from_*`, `Type.open`, or `Type.with_capacity`.

## Generics

```blood
@derive(Copy, Eq)
struct Pair<T> {
    first: T
    second: T
}

let p: Pair<u64> = Pair { first: 1, second: 2 }
```

Write `Pair<u64> { ... }` explicitly when nothing else fixes `T`. See [Generics and traits](generics-traits.html).

## Recursive structs

A struct cannot contain itself directly (`unsupported_type`). Break the cycle with `Vec` or `Option<Box<T>>`:

```blood
struct TreeNode {
    value: u64
    children: Vec<TreeNode>
}

struct Node {
    label: str
    next: Option<Box<Node>>
}
```

Use `Box.new(x)` to allocate, `.view()` to read, `.take()` to move out leaving an empty box, and `.into_inner()` to consume it. See [Linear types, Box, and Shared](linear-types-box-shared.html).

## Destructuring

Struct patterns are irrefutable, so `let` needs no `else`.

```blood
let Point { x, y: py } = p      // rename y to py
let Point { x, .. } = p         // ignore remaining fields

for Point { x, y } in points {
    // use x and y
}
```

Use `{ x: _ }` to ignore one field, or nest patterns like `Outer { p: Point { x, y }, tag }`.

:::trap Two common struct errors
`struct Node { next: Node }` fails with `unsupported_type` because its size is infinite; wrap the field in `Vec` or `Option<Box<Node>>`. Adding `@derive(Copy)` to a struct with `str`, `Vec`, or `Box` fails with `invalid_copy`.
:::

:::exercise Config with defaults and a private counter
Define `Retry` (`attempts: u64 = 3`, `delay_ms: u64 = 100`) with `@derive(Copy, Eq, Show)` and `Job` (`pub name: str`, `priv tries: u64 = 0`) with `Job.new` and `Job.record(mut j: Job) -> u64`. Update a `Retry` base and test recording twice.

:::answer Show the code
```blood
@derive(Copy, Eq, Show)
pub struct Retry {
    pub attempts: u64 = 3
    pub delay_ms: u64 = 100
}

pub struct Job {
    pub name: str
    priv tries: u64 = 0
}

pub fn Job.new(move name: str) -> Job {
    Job { name }
}

pub fn Job.record(mut j: Job) -> u64 {
    j.tries += 1
    j.tries
}

test "retry and job" {
    let base = Retry { attempts: 5 }
    let fast = Retry { delay_ms: 20, ..base }
    assert fast.attempts == 5 && base.delay_ms == 100

    let job = Job.new("sync")
    assert job.record() == 1
    assert job.record() == 2
}
```
:::
:::

## What comes next

Continue with [Enums and pattern matching](enums-pattern-matching.html) for variants and exhaustive `match`, or [Derives and compile-time code generation](derives.html) for trait generation. See the [JSON API capstone](capstone-json-api.html) for structs in a full service.
