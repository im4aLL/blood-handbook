Structs are Blood's record type: a named bundle of fields that carries your data with its own ownership. This lesson covers declaring structs with default field values, constructing them with shorthand and anonymous literals, updating from a base value with `..`, understanding exactly which fields move and which copy, adding methods and companion constructors, hiding fields with `priv`, nesting structs, writing generic structs, and breaking recursive shapes through `Vec` or `Box`. It closes with destructuring patterns and the first derive you should reach for on value types.

By the end you will be able to model a small domain type with defaults that stay readable at call sites, decide when `@derive(Copy)` is appropriate and when a value must move or clone, update configuration values without repeating every field, and recognize the recursive-struct error before the compiler reports it.

## Declaring structs, defaults, shorthand, and option bundles

A struct declaration lists fields with their types; fields may be separated by commas or new lines. A field may declare a default, which callers leave out at construction. A field with no default must be supplied, or the literal is `missing_struct_field`; naming a field the struct does not declare is `extra_struct_field`. If every field has a default, `Config {}` constructs the default record. Defaults can be literals, constants, enum variants, lists, or other struct values, and they are evaluated when the value is built.

Struct literals support shorthand: `Row { next, n: 0 }` takes `next` from a local with that name and writes `n` as `0`. The literal's type usually comes from its expected slot; when it is not fixed, write `Point { x: 3 }` explicitly. The anonymous form `.{ x: 3 }` works whenever the expected type is known, which is why labeled calls and typed returns can stay short. Write `pub` on an exported field and `priv` on a hidden one; a bare field currently parses as public, so be explicit on new code. Private fields are read only inside their package and written, constructed, updated, or destructured only inside their namespace.

A struct is also the idiomatic bundle for a function's options. A function taking `paging: Paging` can be called `list("ab", offset: 5)` or `list("ab", .{ offset: 5 })`; the labels fill that struct parameter and omitted fields use the defaults. That pattern is covered from the call-site side in [Functions, methods, and closures](functions-methods-closures.html).

`@derive(Copy, Eq, Show)` is the usual starting trio for a small value struct. `Copy` lets assignments and argument passing duplicate the value bit for bit; `Eq` makes `==` and `!=` compare fields; `Show` gives interpolation and `std.text.show` text of the form `Type { field: value, ... }`. Derives are covered in more depth in [Derives and compile-time code generation](derives.html).

```blood title="src/structs.blood"
namespace structs_demo

@derive(Copy, Eq, Show)
struct Point {
    x: i64
    y: i64 = 0
}

struct Row {
    next: u64
    n: u64 = 0
    label: str = ""
}

test "defaults, shorthand, and derived traits" {
    let p = Point { x: 3 }
    let same = Point { x: 3 }
    assert p.y == 0 && p.x == 3
    assert same == p
    assert "$p" == "Point { x: 3, y: 0 }"

    let next = 7u64
    let row = Row { next, label: "batch" }
    assert row.next == 7 && row.n == 0 && row.label == "batch"
}
```

## Copy, move, and update syntax

Ownership is declared once on the type. `@derive(Copy)` types copy bitwise: numbers, `bool`, tuples of Copy values, structs of Copy fields, enums of Copy payloads. A type that holds `str`, `Vec`, `Box`, `Map`, or any other owner cannot derive `Copy`; the checker refuses with `invalid_copy`, because duplicating its heap storage is not a bit copy. Any type without `Copy` is affine: assigning it, passing it by value to a function that takes ownership, or returning it moves the value. A local's last use moves it for free. To duplicate an affine value on purpose, call `.clone()`, which is built in and deep-copies the owned parts. Never derive `Clone` and never write `impl std.Clone`; see [Clones and the clone ladder](clones-clone-ladder.html) for the full copy ladder.

Update syntax builds a new struct from an existing base: `Row { n: 6, ..old }` writes `n: 6` and takes every omitted field from `old`. Written fields evaluate in the order they appear, then the base is read. When the base is Copy, it stays usable afterward, which makes layered configurations easy:

```blood
let tuned = Options { timeout_ms: 250, ..base }
```

When the base is affine, `..old` moves the omitted fields that are not `Copy` out of `old`. In `Row { n: 6, ..old }`, `next` is a `u64` and copies, while a `str` or `Vec` field moves; do not use those moved fields through `old` afterward. If you need both values, clone the base first or clone the specific fields. The explicit spelling `..move old` is accepted when you want the move visible at the call site. A base that is only a `view` is rejected with `type_mismatch`; the update base must be a place or a value. For generic structs, the type arguments are inferred from the base, so `Pair { a: 1, ..base }` needs no repeated `<u64, bool>`.

```blood title="src/update.blood"
namespace update_demo

@derive(Copy, Eq, Show)
struct Options {
    retries: u64 = 3
    timeout_ms: u64 = 1000
    verbose: bool = false
}

struct Row {
    next: u64
    n: u64
    label: str
    tags: Vec<str>
}

@derive(Copy, Eq)
struct Span { start: u64, end: u64 }

struct Report {
    title: str
    lines: Vec<str>
}

test "Copy update keeps the base" {
    let base = Options { retries: 5 }
    let tuned = Options { timeout_ms: 250, ..base }
    assert tuned.retries == 5 && tuned.timeout_ms == 250 && !tuned.verbose
    assert base.timeout_ms == 1000
}

test "affine update moves non-Copy fields" {
    let old = Row { next: 1, n: 4, label: "old", tags: [] }
    let newer = Row { n: 6, ..old }
    assert newer.next == 1 && newer.n == 6
    assert newer.label == "old" && newer.tags.len() == 0
}

test "Copy versus move" {
    let span = Span { start: 0, end: 4 }
    let copy = span
    assert copy.start == 0 && span.end == 4

    let report = Report { title: "log", lines: [] }
    let moved = report
    assert moved.title == "log"
}
```

In the last test, reading `report` after `let moved = report` would be `use_after_move`; `Span` works both ways because it derives `Copy`.

## Methods, nested structs, and private fields

Methods on a struct are free functions whose first parameter has the struct type, declared in the same namespace as the struct: `fn Account.deposit(mut a: Account, amount: u64)`. Call them with a dot. The receiver's `mut` is supplied automatically, so `account.deposit(250)` works without writing `mut` at the call. Constructors follow the companion naming convention `Type.new`, `Type.from_*`, `Type.open`, and `Type.with_capacity`; a constructor that stores an owned `str` parameter into a field should take it by `move` or call `.clone()`, because an ordinary parameter is only a read borrow.

A nested struct is simply a field whose type is another struct. Build it with a literal or a local and use dotted field paths to read or write through it: `customer.address.city`, `rows[i].n = 5`. Writing through a field path mutates in place. Methods can take nested values as parameters or return them, and patterns can destructure nested fields.

A `priv` field is visible for reading across the declaring package, but constructing, updating, or destructuring the struct with that field is restricted to the struct's namespace; writing a private field from outside its namespace is `sealed_field_write`. Give callers a `pub` constructor and `pub` methods that keep invariants, such as `Account.new`, `Account.balance`, and `Account.deposit` below. A method marked `priv fn Type.f` is available only in its own file. [Files, namespaces, and visibility](files-namespaces-visibility.html) has the complete visibility table.

```blood title="src/nested.blood"
namespace nested_demo

struct Address {
    city: str
    zip: str
}

struct Customer {
    name: str
    address: Address
}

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

test "nested structs and private fields" {
    let address = Address { city: "London", zip: "N1" }
    let customer = Customer { name: "ada", address }
    assert customer.address.city == "London"

    let account = Account.new("ada")
    account.deposit(250)
    assert account.owner == "ada" && account.balance() == 250
}
```

:::tip Derive Copy for small plain data
If every field is a number, `bool`, fixed-size array of `Copy` values, or another `Copy` struct, derive `Copy` alongside `Eq` and `Show`. Copying a small tuple-like value is cheaper and clearer than threading `move` and `.clone()` through every helper. Once a field owns `str`, `Vec`, or `Box`, leave `Copy` off and let the compiler track moves; clone explicitly only where two owners are genuinely needed.
:::

## Generics, recursion, and destructuring

A generic struct declares type parameters in its header: `struct Triple<T> { a: T, b: T, c: T }`. Type arguments are inferred from field values or from the expected type, so `let p: Triple<u64> = Triple { a: 1, b: 2, c: 3 }` is enough; write `Triple<u64> { ... }` explicitly when nothing else fixes the type. `@derive` on a generic struct writes one generic impl that each instantiation reuses. Generic bounds and inference are covered in [Generics and traits](generics-traits.html).

A struct cannot contain itself directly; `struct Node { next: Node }` is `unsupported_type`. Break the cycle with storage that is a fixed-size handle or a growable buffer: `children: Vec<TreeNode>` lets a node own an arbitrary number of children, and `next: Option<Box<Chain>>` gives a chain a link and a `None` terminator. `Option<Self>` alone is not enough because the payload is still stored inline. Enums, by contrast, can recurse directly through their variants; the tradeoff is that matching by value on a deep recursive enum can copy tails, so use `Box` or an index arena for long chains. `Box.new(x)` allocates one owning box, `.view()` reads the boxed value, `.take()` moves it out leaving an empty box, and `.into_inner()` consumes the box. See [Linear types, Box, and Shared](linear-types-box-shared.html).

Struct patterns destructure fields by name in `match`, `for`, and `let`. Shorthand `{ x, y }` binds fields to locals with the same names, `{ x: px }` renames, `{ x: _ }` ignores a field, and `{ x, .. }` ignores every remaining field. Struct patterns are irrefutable, so `let Point { x, y } = p` needs no `else`; enum variants in `let` are refutable and require an `else` block (see [Enums and pattern matching](enums-pattern-matching.html)). Nested patterns compose: `Outer { p: Point { x, y }, tag }` binds `x`, `y`, and `tag` from a nested value.

```blood title="src/generic_recursive.blood"
namespace generic_demo

@derive(Copy, Eq, Show)
struct Triple<T> {
    a: T
    b: T
    c: T
}

struct TreeNode {
    value: u64
    children: Vec<TreeNode>
}

fn TreeNode.leaf(value: u64) -> TreeNode {
    TreeNode { value, children: [] }
}

struct Chain {
    label: str
    next: Option<Box<Chain>>
}

fn Chain.new(move label: str, move next: Option<Box<Chain>>) -> Chain {
    Chain { label, next }
}

@derive(Copy, Eq)
struct Style {
    color: u32
    bold: bool = false
    size: u32 = 12
}

fn is_bold(st: Style) -> bool {
    let Style { bold, .. } = st
    bold
}

@derive(Copy, Eq)
struct Point { x: i64, y: i64 }

test "generic, recursive, and destructured structs" {
    let p: Triple<u64> = Triple { a: 1, b: 2, c: 3 }
    let q: Triple<u64> = Triple { a: 1, b: 2, c: 4 }
    let same: Triple<u64> = Triple { a: 1, b: 2, c: 3 }
    assert p != q && p.a == 1 && p == same

    let leaf = TreeNode.leaf(7)
    let children: Vec<TreeNode> = []
    children.push(move leaf)
    let root = TreeNode { value: 1, children }
    assert root.children.len() == 1 && root.children[0].value == 7

    let tail = Chain.new("tail", .None)
    let head = Chain.new("head", .Some(Box.new(move tail)))
    match head.next {
        .Some(node) => assert node.view().label == "tail",
        .None => assert false,
    }

    let style = Style { color: 0xffu32, bold: true }
    assert is_bold(style)
    let Style { color, .. } = style
    assert color == 255

    let point = Point { x: 3, y: 4 }
    let Point { x, y: py } = point
    assert x == 3 && py == 4

    let points: [Point; 2] = [Point { x: 1, y: 2 }, Point { x: 3, y: 4 }]
    let sum: i64 = 0
    for Point { x: px, y } in points {
        sum += px + y
    }
    assert sum == 10
}
```

:::trap Recursive struct and Copy mistakes
Two struct errors show up early. `struct Node { next: Node }` is rejected as `unsupported_type` because the layout would be infinitely large; wrap the field in `Vec`, or use `Option<Box<Node>>` for an optional link. Separately, `@derive(Copy)` on a struct with a `str`, `Vec`, or `Box` field fails with `invalid_copy`; drop `Copy` and move or `.clone()` the value instead. In an update `Row { n: 6, ..old }`, remember that non-`Copy` fields move out of `old`, so `old` is not a second owner afterward.
:::

:::exercise Config with defaults, update, and a private counter
Write `pub struct Retry { pub attempts: u64 = 3, pub delay_ms: u64 = 100 }` deriving `Copy, Eq, Show`, and `pub struct Job { pub name: str, priv tries: u64 = 0 }` with `pub fn Job.new(move name: str) -> Job`, `pub fn Job.record(mut j: Job) -> u64` (increment and return `tries`), and `fn schedule(job: Job, retry: Retry) -> str` returning `"${job.name}: ${job.tries} tries, ${retry.attempts} attempts"`. In a test, update a `Retry` base with `Retry { delay_ms: 250, ..base }`, call `record` twice, and call `schedule(job, attempts: 4)`.

:::answer Retry and job solution
```blood
namespace job_demo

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

priv fn schedule(job: Job, retry: Retry) -> str {
    "${job.name}: ${job.tries} tries, ${retry.attempts} attempts"
}

test "update, private state, and labeled options" {
    let base = Retry { attempts: 5 }
    let tuned = Retry { delay_ms: 250, ..base }
    assert tuned.attempts == 5 && tuned.delay_ms == 250
    assert base.delay_ms == 100

    let job = Job.new("sync")
    assert job.record() == 1
    assert job.record() == 2
    assert schedule(job, attempts: 4) == "sync: 2 tries, 4 attempts"
}
```
:::
:::

## What comes next

Structs model the fields of your data; enums model the alternatives. Continue with [Enums and pattern matching](enums-pattern-matching.html) to add variants, exhaustive `match`, and nested patterns, then see how the standard traits are generated in [Derives and compile-time code generation](derives.html). To apply records, updates, and methods inside a tested service, try the [Capstone: Build a JSON API and web service](capstone-json-api.html).
