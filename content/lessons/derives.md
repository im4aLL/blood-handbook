`@derive(...)` generates trait implementations at compile time by running a Blood deriver function in the BIR VM. The generated code is type-checked like hand-written code, so invalid derives fail with normal diagnostics.

## What a derive does

- Applies to non-linear structs and enums. `linear` types cannot derive.
- `.clone()` is built in and structural. Never put `Clone` or `std.Clone` in `@derive(...)` or write `impl std.Clone`.
- `std.Copy`, `std.Discard`, `std.Storable`, `std.Portable`, and `std.Shareable` are structural markers; opt in with `@derive(Copy)` where allowed, never with an explicit `impl`.
- On generic types, `@derive` emits one impl instantiated whenever type arguments satisfy the derived traits.

| Derive | Generates |
|---|---|
| `Copy` | Bitwise copy marker. All fields must meet `std.Copy` (not `str`, `Vec`, `buf`). |
| `Eq`, `Ord` | Field-by-field equality and order (`==`, `!=`, `<`, `<=`, `>`, `>=`). Enums compare tag first. |
| `Hash` | FNV-1a hash of fields in order for `Map` and `Set` keys. |
| `Show` | `std.Show` text: `Point { x: 1, y: 2 }`, `Shape.Circle { r: 1 }`, `Status.Open`. |
| `Default` | `std.Default.default()`. Mark an enum variant with `@std.Default(default)`. |
| `std.Json` | JSON encode/decode, configured with `@std.Json(...)`. |
| `cli.Command` | CLI spec and parser driven by `cli.parse` or `cli.run`. |
| `http.Api` | Router, typed client, and `Service.Http` members. |
| `sql.Row` | Column-to-field decoding (`sql.Table` also emits `sql.Row`). |
| `std.SoA` | Columnar `{T}.SoA` companion with `View`, `Ref`, and `Iter`. |
| `bind.Pack`, `std.Draw`, `abi.C`, `abi.Metal` | Binary codec, `std.Tape` drawing, C ABI layout, Metal shader layout. |

## Copy, Eq, Ord, Hash, and Show

```blood
@derive(Copy, Eq, Ord, Show, Hash)
pub struct Point { x: u64, y: u64 }

let p = Point { x: 1, y: 2 }
let q = p                                  // Copy: bitwise copy
let same = p == q                          // true
let less = p < Point { x: 2, y: 0 }        // true (lexicographical by field)
let text = std.text.show(p)                // "Point { x: 1, y: 2 }"
let interp = "point $p"                    // "point Point { x: 1, y: 2 }"

let m: Map<Point, str> = Map.new()
m.insert(p, "origin")                      // Hash + Eq map key
```

- Customize a field's `Show` output with `@std.Show(show: f)` where `fn f(x: FieldType, mut s: str)`.
- Views and slices meet `std.Copy` by copying the header, not the referent.

:::trap Copy is not Clone
Adding a `str`, `Vec<T>`, or `buf<T>` field to a `Copy` struct fails with `invalid_copy`. Drop `Copy` and call `.clone()`, and never write `Clone` in `@derive(...)` (refused as `derive_attr`).
:::

## JSON with @derive(std.Json)

```blood
@derive(std.Json, Eq, Show)
pub struct Observation {
    @std.Json(rename: "target")
    name: str,
    @std.Json(omit_empty: true)
    crater: Option<str>,
}

let a = Observation { name: "Mimas", crater: .Some("Herschel") }
std.json.encode(a)                         // {"target":"Mimas","crater":"Herschel"}

let b = Observation { name: "Mimas", crater: .None }
std.json.encode(b)                         // {"target":"Mimas"}
std.json.decode<Observation>(r#"{"target":"Mimas"}"#)?  // crater becomes .None
```

- `std.json.encode<T: std.Json>(value) -> str`
- `std.json.decode<T: std.Json>(text) -> T fails { std.json.Bad }` (`Bad` has `field`, `expected`, `found`, `at`).
- Default wire format: JSON object with field names. Unknown keys are skipped; missing keys use defaults or `.None` for `Option`.
- Enums encode as `"Name"` (unit) or `{"Name":{...}}` (fields; positional fields use keys `"0"`, `"1"`, ...).

| `@std.Json(...)` key | Effect |
|---|---|
| `rename: "wire"` | Wire name for field or variant. |
| `rename_all: "camelCase"` | Case conversion on struct fields or enum variants. |
| `omit_empty: true` | Skip `None`, `""`, empty `Vec`, or empty `Map<str, T>`; fill default/empty on decode. |
| `default: true` | Use `std.Default.default()` for missing keys. |
| `alias: "old"` | Extra accepted decode name. |
| `deny_unknown_fields: true` | Fail `std.json.Bad` on unknown keys. |
| `flatten: true` | Inline a nested struct's keys. |
| `tag: "type"` | Internally tag an enum (`{"type":"Name"}`). |
| `raw: true` | `str` field holding raw JSON text. |
| `transparent: true` | Single-field struct encodes directly as that field. |

## CLI parsing with @derive(cli.Command)

```blood
/// greet [-n N] NAME...
@derive(cli.Command)
pub struct Greet {
    @cli.Command(short: "n", help: "Times to greet", default: "1")
    count: u64,
    @cli.Command(positional: true, help: "Who to greet")
    names: Vec<str>,
}

let g = cli.parse<Greet>(["-n", "2", "ana", "bob"])?  // g.count == 2, g.names == ["ana", "bob"]
```

```blood
pub fn main() -> u8 needs { std.sys.Env, std.sys.Stdio } {
    try {
        let g = cli.parse<Greet>(std.os.args())?
        for name in g.names { std.sys.Stdio.write_out("hello, $name\n")? }
        0
    } catch {
        std.sys.IoError { .. } => 1,
        u => cli.report(u),                // prints cli.Usage and returns exit code
    }
}
```

- Run with `blood run app.main -- -n 3 ana`. Fields default to `--name` (`bool` flag, `Vec<T>` repeatable, `Option<T>` optional).
- `enum` derives subcommands; nested `cli.Command` fields contribute options or subcommands.
- On a `fn`, `@derive(cli.Command)` generates `Command_for_<fn>` returning `u8` (or `2` on usage error).

| Group | `@cli.Command(...)` keys |
|---|---|
| Header | `name`, `about`, `version`, `after_help` |
| Roles | `positional`, `root`, `flag`, `count`, `last_wins`, `exclusive`, `arity`, `default_missing`, `delimiter` |
| Scanning | `short`, `long`, `alias`, `negatable`, `negate`, `allow_hyphen_values`, `trailing_var_arg`, `prescan`, `early_exit`, `env`, `require`, `conflicts` |
| Help | `help`, `default`, `value_name`, `hidden`, `short_help`, `complete`, `section` |

## http.Api and sql.Row

### http.Api

Generates `Users.Http.{Routes, Route, Url, App, Client}` from a `service`. Requires `blood pkg add http` and `blood pkg lock` (see [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html)).

```blood
@derive(std.Json, Eq, Show)
pub struct User { id: i64, name: str }

@derive(http.Api)
service Users {
    @http.get(path: "/users/{id}")
    fn get(id: i64) -> User
}

layer Users.Live: Users {
    fn get(id: i64) -> User { User { id, name: "Ada" } }
}

// Loopback test (no socket):
provide { Users.Live, Users.Http.App, http.Call.Loopback } {
    let name = Users.Http.Client { base: "http://local" }.get(42)?.name  // "Ada"
}
```

```blood
// Server entry:
pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Users.Live, Users.Http.App } { http.serve(8080)? }
}
```

- `{id}` binds a matching parameter. Use `@http.body(param)` for request bodies and `status: 201` on `@http.post`.
- Error status mapping: `std.NotFound` -> 404, `std.Malformed` / `std.Overflow` -> 400, bad JSON body -> 422, `std.sys.IoError` -> 500; custom errors implement `http.Status`.

### sql.Row

Matches columns to fields by name; ignores extra columns; fails `sql.Error.Decode` on missing columns. Requires `sql` and `sql.sqlite` packages (see [First-party packages and libraries](first-party-packages.html)).

```blood
@derive(sql.Row)
pub struct Item {
    pub id: i64,
    pub name: str,
    @sql.Row(column: "ord") pub position: i64,
    pub note: Option<str>,
}

provide { std.sys.Clock.Live, std.sys.Random.Live, sql.sqlite.Memory } {
    sql.exec_script("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT NOT NULL, ord INTEGER NOT NULL, note TEXT)")?
    let name = "alpha"
    let row = sql"INSERT INTO items(name, ord) VALUES($name, 4) RETURNING id, name, ord, note".returning_one<Item>()?
    // row.name == "alpha", row.position == 4, row.note is .None
}
```

- Supported types: `bool`, `i8`..`i64`, `u8`..`u64`, `f32`, `f64`, `str`, `Vec<u8>`, `sql.FromVal`, and single-level `Option<T>`.
- `@derive(sql.Table)` adds table helpers and also derives `sql.Row` (requires `@sql.Table(name: "...")`; field keys: `pk`, `column`, `unique`, `sql_type`, `default_expr`).
- Refused on non-structs, linear structs, tuple structs, refined fields, unknown keys, duplicate column names, `Option<Option<T>>`, and unsupported types.

## Writing your own derive

Attach `@deriver(f)` to a `pub trait`, where `fn f(schema: std.meta.Schema) -> std.meta.DerivePlan` (optionally `fails { std.meta.Refused }`).

```blood
pub fn weigh_gen(schema: std.meta.Schema) -> std.meta.DerivePlan {
    let b = std.meta.builder(schema)
    let v = std.meta.param(mut b, 0)
    let t = std.meta.u64_ty(mut b)
    let names: Vec<str> = match schema.defs[schema.target.id].shape {
        std.meta.DefShape.Struct { fields } => [f.name.clone() for f in fields],
        _ => [],
    }
    let acc = std.meta.uint_lit(mut b, 0)
    for name in names { acc = quote { let w: $(t) = $v.$(name); w + $acc } }
    let body = quote { let total: $(t) = $acc; total }
    std.meta.emit(b, [std.meta.ImplFn { name: "weigh", overflow: std.meta.OverflowMode.Default, body }])
}

@deriver(weigh_gen)
pub trait Weigh { fn weigh(v: Self) -> u64; }

@derive(Weigh, Copy)
pub struct Parcel { first: u64, second: u64 }
// Parcel { first: 2, second: 3 }.weigh() == 5
```

- Return `fail std.meta.Refused { field, reason }` to report a `derive_attr` error on `@derive(...)`.
- `@deriver` options: `attrs` (parsed `@YourTrait(...)` struct), `uses` (sealed helper defs), `outputs` (companion defs like `"struct {T}.SoA"`), `forward_derives`.
- Reference implementations: [`std/soa.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/soa.blood), [`std/json.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/json.blood), and [`std/num.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/num.blood).

:::tip Prefer derives and tables over switches
Derive shape-based behavior or drive it from a `const` table so adding a variant updates code automatically instead of drifting.
:::

:::exercise Configure a JSON record
Add `@derive(std.Json, Eq, Show)` to `Reading { sensor: str, value: f64, note: Option<str> }` so empty `note` encodes as `{"id":"s1","v":2.5}` and present `note` encodes under `"comment"`. Explain which basic derives cannot be added and why.

:::answer Show solution
```blood
@derive(std.Json, Eq, Show)
pub struct Reading {
    @std.Json(rename: "id")
    sensor: str,
    @std.Json(rename: "v")
    value: f64,
    @std.Json(rename: "comment", omit_empty: true)
    note: Option<str>,
}

test "reading wire format" {
    let empty = Reading { sensor: "s1", value: 2.5, note: .None }
    assert std.json.encode(empty) == r#"{"id":"s1","v":2.5}"#
    let noted = Reading { sensor: "s1", value: 2.5, note: .Some("calm") }
    assert std.json.encode(noted) == r#"{"id":"s1","v":2.5,"comment":"calm"}"#
}
```

`@derive(Copy)` fails with `invalid_copy` because `str` is a heap owner. `Clone` is never written in `@derive(...)` because `.clone()` is built in. `Eq`, `Ord`, `Hash`, and `Show` all work (`Ord` on `f64` places NaN after all numbers with `unordered`).
:::
:::

## What comes next

Next: [Refinement types](refinement-types.html). For more on `http.Api` and `sql.Row`, see [First-party packages and libraries](first-party-packages.html), [std-tour](std-tour.html), and the [JSON API capstone](../index.html#capstones).
