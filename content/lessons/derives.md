A derive is Blood's code generation hook: you write the shape of a type once, put `@derive(...)` on it, and the compiler calls a Blood function that emits the trait implementations for you. The generated code is checked like hand-written code, so a derive that cannot work on your type fails at compile time with a real diagnostic.

This lesson covers the everyday derives (`Copy`, `Eq`, `Ord`, `Hash`, `Show`, `Default`), JSON with `@derive(std.Json)`, command-line parsing with `@derive(cli.Command)`, the high-level `http.Api` and `sql.Row` derives, and how to write your own compile-time derive function with `@deriver`, `std.meta`, and `quote`.

## What a derive does

`@derive(Name, ...)` on a `struct` or `enum` asks the trait named `Name` for its deriver. Each standard trait such as `std.Eq` or `std.Json` attaches one with `@deriver(fn_name)`. During compilation the compiler evaluates that Blood function in the BIR VM, turns its plan into definitions, and checks those definitions exactly like code you wrote. That is why a derived impl can be used anywhere a manual impl can, and why a bad derive produces a normal checker error instead of silent bad code.

A few boundaries are structural:

- `@derive` applies to non-linear structs and enums. A `linear` type does not derive; get the diagnostic and write the consuming functions yourself.
- `Copy` is the structural copy marker, and `Eq`, `Ord`, `Hash`, `Show`, and `Default` are ordinary traits. `==` and `!=` dispatch through `std.Eq`; `<`, `<=`, `>`, and `>=` dispatch through `std.Ord`.
- `.clone()` is built in. Never put `Clone` or `std.Clone` in `@derive(...)`, and never write `impl std.Clone`; both are refused. Clone is decided structurally from a type's parts.
- `std.Copy`, `std.Discard`, `std.Storable`, `std.Portable`, and `std.Shareable` are structural markers too. You opt in with `@derive(Copy)` where allowed, never with an explicit `impl`.
- On a generic struct or enum, `@derive` writes one impl that each use instantiates, as long as the type arguments satisfy the derived traits.

Common derives in 0.0.27:

| Derive | What it generates |
|---|---|
| `Copy` | Bitwise copy marker. Every field must meet `std.Copy`; `str`, `Vec`, `buf`, and other owners do not. |
| `Eq`, `Ord` | Field-by-field equality and total order. Enums compare variant position (tag) first. |
| `Hash` | FNV-1a hash of the fields in order, for `Map` and `Set` keys. |
| `Show` | `std.Show` text: `Point { x: 1, y: 2 }`, `Shape.Circle { r: 1 }`, `Status.Open`. |
| `Default` | `std.Default.default()`. On an enum, mark one variant with `@std.Default(default)`. |
| `std.Json` | `std.Json` encode and decode, configured with `@std.Json(...)`. |
| `cli.Command` | `cli.Command` spec and decode, driven by `cli.parse` or `cli.run`. |
| `http.Api` | Router, typed client, and generated `Http` layer members for a service. |
| `sql.Row` | Column-to-field decoding. `sql.Table` also emits `sql.Row`. |
| `std.SoA` | A columnar `{T}.SoA` companion with `View`, `Ref`, and `Iter`. |
| `bind.Pack`, `std.Draw`, `abi.C`, `abi.Metal` | Binary codec, `std.Tape` drawing, C ABI layout, and Metal shader layout. |

## Copy, equality, ordering, hashing, and Show

Small records are where basic derives pay off immediately. `@derive(Copy, Eq, Ord, Show, Hash)` gives you a value type that copies in one load, compares by value, sorts, prints, and works as a map key.

```blood title="src/point.blood"
namespace app

@derive(Copy, Eq, Ord, Show, Hash)
pub struct Point { x: u64, y: u64 }

test "copy and compare by value" {
    let p = Point { x: 1, y: 2 }
    let q = p
    assert p == q
    assert p != Point { x: 1, y: 3 }
    assert p < Point { x: 2, y: 0 }
}

test "show prints the type and fields" {
    let p = Point { x: 1, y: 2 }
    assert std.text.show(p) == "Point { x: 1, y: 2 }"
    assert "point $p" == "point Point { x: 1, y: 2 }"
}

test "hash and eq make a map key" {
    let m: Map<Point, str> = Map.new()
    m.insert(Point { x: 1, y: 2 }, "origin")
    assert m.contains(Point { x: 1, y: 2 })
    assert !m.contains(Point { x: 2, y: 1 })
}

test "ord sorts lexicographically by field" {
    let pts: Vec<Point> = [Point { x: 2, y: 0 }, Point { x: 1, y: 5 }]
    pts.sort()
    assert pts[0].x == 1
    assert pts[1].x == 2
}
```

`@derive(std.Show)` also accepts a field-level function with `@std.Show(show: f)`, where `f` has the shape `fn f(x: <field type>, mut s: str)`. Use it when a field should print differently from its `Show` impl, such as redacting a secret.

A `Copy` derive requires every field to meet `std.Copy`. If you add a `str`, `Vec<T>`, or `buf<T>` field, the compiler rejects the derive with `invalid_copy` and names the field. Drop `Copy` and clone the owning value when you need two owners. Views and slices do meet `std.Copy` by copying the reference or slice header, not the referent.

:::trap Copy is not Clone
`@derive(Copy)` is all-or-nothing and has nothing to do with `.clone()`. A type containing `str` or `Vec` is never `Copy`, so give it `Eq`, `Show`, or `Json` instead and call `.clone()` at the two places that need independent owners. Writing `Clone` in `@derive(...)` is refused as `derive_attr`.
:::

## JSON with @derive(std.Json)

`@derive(std.Json)` implements `std.Json`, which gives you two functions:

- `std.json.encode<T: std.Json>(value) -> str`
- `std.json.decode<T: std.Json>(text) -> T fails { std.json.Bad }`

On a struct, the default wire format is a JSON object with the field names as keys. Missing keys use the field's declared default, or `.None` for an `Option`, and other fields without a default are required. Unknown keys are skipped. A wrong type, a missing required field, a duplicate key, or `null` where the type does not allow it fails `std.json.Bad` with `expected`, `found`, and `field` set.

Configure keys and presence with `@std.Json(...)`:

```blood title="src/observation.blood"
namespace app

@derive(std.Json, Eq, Show)
pub struct Observation {
    @std.Json(rename: "target")
    name: str,
    @std.Json(omit_empty: true)
    crater: Option<str>,
}

test "encodes a renamed key and omits an empty option" {
    let with_crater = Observation { name: "Mimas", crater: .Some("Herschel") }
    assert std.json.encode(with_crater) == r#"{"target":"Mimas","crater":"Herschel"}"#
    let without = Observation { name: "Mimas", crater: .None }
    assert std.json.encode(without) == r#"{"target":"Mimas"}"#
}

test "decodes and fills a missing option" {
    let back = std.json.decode<Observation>(r#"{"target":"Mimas"}"#)?
    assert back == Observation { name: "Mimas", crater: .None }
}

test "bad json fails with the field name" {
    let got = try {
        let _ = std.json.decode<Observation>(r#"{"target":1}"#)?
        ""
    } catch { b => b.field ?? "" }
    assert got == "target"
}
```

`@std.Json(omit_empty: true)` skips a key when the field holds its empty value: `Option.None`, `""`, an empty `Vec`, or an empty `Map<str, T>`. On decode, a missing key becomes the declared default or that same empty value.

Other `@std.Json(...)` keys cover the rest of the format without hand-written codecs:

| Key | Effect |
|---|---|
| `rename: "wire"` | Explicit wire name for a field or enum variant. |
| `rename_all: "camelCase"` | Case conversion on a struct's fields or an enum's variants. |
| `default: true` | Populate a missing key from `std.Default.default()`. |
| `alias: "old"` | Extra name accepted on decode; encode keeps the canonical name. |
| `deny_unknown_fields: true` | Fail `std.json.Bad` on an unknown key instead of skipping it. |
| `flatten: true` | Inline a nested struct's keys into the enclosing object. |
| `tag: "type"` | Internally tag an enum with a key; unit variants become `{"type":"Name"}`. |
| `raw: true` | A `str` field holding one complete JSON value as text. |
| `transparent: true` | A single-field struct encodes as that field directly. |

Enums encode as `"Name"` for unit variants, `{"Name":{...}}` for variants with fields, and positional variant fields use keys `"0"`, `"1"`, and so on. For diagnostics, `std.json.Bad` carries `field`, `expected`, `found`, and `at`, so you can report exactly where decoding stopped.

## Derive a command-line parser

`@derive(cli.Command)` turns a struct into a command description. Each field is `--name` by default; a `bool` field is a flag, `Vec<T>` collects repeated values, and `Option<T>` makes a value optional. Add `@cli.Command(...)` to rename a field, give it a short spelling, mark it positional, set a default, or supply help text.

```blood title="src/cli_app.blood"
namespace app

/// `greet [-n N] NAME...`: greet each name `n` times (default once).
@derive(cli.Command)
pub struct Greet {
    @cli.Command(short: "n", help: "How many times to greet", default: "1")
    count: u64,
    @cli.Command(positional: true, help: "Who to greet")
    names: Vec<str>,
}

/// Greet every name in `g`.
pub fn greet(g: Greet) needs { std.sys.Stdio } fails { std.sys.IoError } {
    for name in g.names {
        for _ in 0..g.count {
            std.sys.Stdio.write_out("hello, $name\n")?
        }
    }
}

/// Parse argv, greet, or report usage.
pub fn main() -> u8 needs { std.sys.Env, std.sys.Stdio } {
    try {
        let g = cli.parse<Greet>(std.os.args())?
        greet(g)?
        0
    } catch {
        std.sys.IoError { .. } => 1,
        u => cli.report(u),
    }
}

test "parses count and names" {
    let parsed = cli.parse<Greet>(["-n", "2", "ana", "bob"])?
    assert parsed.count == 2
    assert parsed.names.len() == 2
    assert parsed.names[0] == "ana"
    assert parsed.names[1] == "bob"
}
```

Run it with `blood run app.main -- -n 3 ana`. `cli.parse<Greet>(args)` returns `T` and fails `cli.Usage`; `cli.report(usage)` prints the message and returns the exit code, which is why `main` returns `u8`. Note that `main` needs `std.sys.Env` for `std.os.args()` and `std.sys.Stdio` for output.

Accepted `@cli.Command(...)` keys fall into a few groups:

- Header keys on a struct or enum: `name`, `about`, `version`, `after_help`. Defaults come from the type name and its first doc line.
- Field roles: `positional`, `root`, `flag`, `count`, `last_wins`, `exclusive`, `arity`, `default_missing`, `delimiter`.
- Spellings and scanning: `short`, `long`, `alias`, `negatable`, `negate`, `allow_hyphen_values`, `trailing_var_arg`, `prescan`, `early_exit`, `env`, `require`, `conflicts`.
- Docs and help: `help`, `default`, `value_name`, `hidden`, `short_help`, `complete`, `section`.

An `enum` derives a command with subcommands: each variant is a subcommand, and its fields are that subcommand's options. A field whose type itself derives `cli.Command` contributes its options (struct) or subcommands (enum) to the parent. On a function, `@derive(cli.Command)` writes a generated `Command_for_<fn>` program entry that parses into the function's parameters, calls it, and returns its `u8` value (or `2` after a usage error).

## Services and rows: http.Api and sql.Row

### http.Api

`@derive(http.Api)` is the high-level HTTP derive. It takes a `service`, reads `@http.get`, `@http.post`, and related attributes on its operations, and generates the routing table, request and response glue, and a typed client. For a service `Users`, the generated members live under `Users.Http`: `Routes`, `Route`, `Url`, `App`, and `Client`. You answer the service with an ordinary `layer`.

```blood title="src/users_api.blood"
namespace app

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

test "call the API without a socket" {
    provide { Users.Live, Users.Http.App, http.Call.Loopback } {
        assert Users.Http.Client { base: "http://local" }.get(42)?.name == "Ada"
    }
}
```

A `{id}` segment in `path` must bind a parameter of the same name. Body parameters use `@http.body(param)`; a success status can be set with `@http.post(path: "/notes", status: 201)`. For a server, provide the layer and the generated app in `main`:

```blood
pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Users.Live, Users.Http.App } {
        http.serve(8080)?
    }
}
```

Derived handlers keep typed `fails` errors scoped to the request. `std.NotFound` answers 404, `std.Malformed` and `std.Overflow` answer 400, `std.sys.IoError` answers 500, and a body that is not the expected JSON answers 422. Your own error type maps through an `impl http.Status`. `http.Call.Loopback` hands requests to the app without opening a socket, so API tests stay fast and deterministic.

This example needs the `http` package. Run `blood pkg add http`, paste the `Dep` and `Grant` lines it prints, then run `blood pkg lock`. Package setup and grants are covered in [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).

### sql.Row

`@derive(sql.Row)` implements `sql.Row` for a non-linear struct with named fields. Decoding matches columns to fields by name; extra columns are ignored, and a missing column fails with `sql.Error.Decode`. Supported field types are `bool`, `i8` to `i64`, `u8` to `u64`, `f32`, `f64`, `str`, `Vec<u8>`, your own `sql.FromVal` types, and a single-level `Option<T>` for a nullable column.

```blood
@derive(sql.Row)
pub struct Item {
    pub id: i64,
    pub name: str,
    @sql.Row(column: "ord") pub position: i64,
    pub note: Option<str>,
}
```

`@sql.Row(column: "ord")` renames a field's column. `@derive(sql.Table)` adds table helpers and also derives `sql.Row`; `@sql.Table(name: "items")` is required for tables, and fields accept `pk`, `column`, `unique`, `sql_type`, and `default_expr`. `sql.Row` is refused on non-structs, linear structs, tuple structs, refined fields, unknown attribute keys, duplicate resolved column names, nested `Option<Option<T>>`, and unsupported field types.

Queries run against whichever SQL layer is provided, for example `sql.sqlite.Memory` in tests:

```blood
test "reads rows into fields" {
    provide { std.sys.Clock.Live, std.sys.Random.Live, sql.sqlite.Memory } {
        sql.exec_script("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT NOT NULL, ord INTEGER NOT NULL, note TEXT)")?
        let name = "alpha"
        let created = sql"INSERT INTO items(name, ord) VALUES($name, 4) RETURNING id, name, ord, note".returning_one<Item>()?
        assert created.name == "alpha"
        assert created.position == 4
        assert created.note.is_none()
    }
}
```

Add the packages with `blood pkg add sql` and `blood pkg add sql.sqlite`, and follow the printed `Dep` and `Grant` lines before `blood pkg lock`. The full query surface, transactions, and migrations are in [First-party packages and libraries](first-party-packages.html).

## Writing your own derive function

The same mechanism that powers `std.Json` and `std.SoA` is available to your own traits. Put `@deriver(f)` on a `pub trait`, where `f` is a pure Blood function with the signature `fn(schema: std.meta.Schema) -> std.meta.DerivePlan` (or the same returning `fails { std.meta.Refused }`). The compiler evaluates `f` in the BIR VM with a budget and checks the definitions in the returned plan.

Inside the function, `std.meta` gives you flat arenas and a builder. `std.meta.builder(schema)` starts the plan; helpers such as `std.meta.param(mut b, 0)`, `std.meta.u64_ty(mut b)`, and `std.meta.uint_lit(mut b, 0)` create typed nodes. `quote { ... }` builds expressions that splice those nodes with `$(...)` and `$name.$(field)`. Finish with `std.meta.emit(b, [std.meta.ImplFn { name, overflow, body }])`.

```blood title="src/weigh.blood"
namespace app

pub fn weigh_gen(schema: std.meta.Schema) -> std.meta.DerivePlan {
    let b = std.meta.builder(schema)
    let v = std.meta.param(mut b, 0)
    let t = std.meta.u64_ty(mut b)
    let names: Vec<str> = match schema.defs[schema.target.id].shape {
        std.meta.DefShape.Struct { fields } => [f.name.clone() for f in fields],
        _ => [],
    }
    let acc = std.meta.uint_lit(mut b, 0)
    for name in names {
        acc = quote { let w: $(t) = $v.$(name); w + $acc }
    }
    let body = quote { let total: $(t) = $acc; total }
    std.meta.emit(b, [std.meta.ImplFn { name: "weigh", overflow: std.meta.OverflowMode.Default, body }])
}

@deriver(weigh_gen)
pub trait Weigh {
    fn weigh(v: Self) -> u64;
}

@derive(Weigh, Copy)
pub struct Parcel { first: u64, second: u64 }

test "the custom derive sums the u64 fields" {
    let p = Parcel { first: 2, second: 3 }
    assert p.weigh() == 5
}
```

The trait declares what the generated code must satisfy; the generator decides how. In this example `weigh` reads each field of a struct and adds it to `total`, so `Parcel { first: 2, second: 3 }.weigh()` is `5`. If a schema does not fit, return `fail std.meta.Refused { field: "second", reason: "not a u64" }` and the compiler reports it as a `derive_attr` diagnostic on the `@derive(Weigh)` line.

Real derivers add options on `@deriver`:

- `attrs: cli.internal.CommandAttrs` (or your own struct) gives the generator parsed `@YourTrait(key: value)` attributes as `attrs` args on the schema.
- `uses: [...]` names definitions the generated code may call, which the compiler seals into the generated home.
- `outputs: [...]` names the companion definitions a deriver may emit, such as `"struct {T}.SoA"` or `"fn {T}.SoA.len"`.
- `forward_derives: [...]` forwards sibling derives to an emitted companion, as `std.SoA` does.

The standard definitions are the reference implementations: [`std/soa.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/soa.blood) shows a large multi-definition deriver, [`std/json.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/json.blood) shows attributes and refusals, and [`std/num.blood`](https://github.com/anomalyco/blood/blob/HEAD/std/num.blood) shows the small `Eq`, `Ord`, `Hash`, and `Default` derivers.

:::tip Prefer derives and tables over switches
When a behavior depends only on a type's shape, derive it or table-drive it from one `const` array. A hand-written `match` over an enum's variants drifts the moment a variant is added, while a derived implementation is regenerated and rechecked for you.
:::

:::exercise Configure a JSON record
Add `@derive(std.Json, Eq, Show)` to a struct `Reading { sensor: str, value: f64, note: Option<str> }` so that it encodes as `{"id":"s1","v":2.5}` when `note` is empty, and `note` appears under the key `"comment"` when present. Then explain which basic derives cannot be added to this struct and why.

:::answer Show solution
Rename `sensor` to `id` and `value` to `v`, mark `note` with `rename` and `omit_empty`, and keep `note`'s type as `Option<str>`:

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

`@derive(Copy)` is rejected with `invalid_copy` because `str` is a heap owner and cannot copy bitwise. `Clone` is never written in `@derive(...)` at all; `.clone()` is built in. `Eq`, `Ord`, `Hash`, and `Show` are accepted here because `str`, `f64`, and `Option` implement them; remember that `Ord` on `f64` places NaN after every number, with `unordered` marking it.
:::
:::

## What comes next

Derives are one kind of type-level tool; the next lesson, [Refinement types](refinement-types.html), constrains values with `where` rules and `.check` constructors so invalid states cannot be built. The other half of this lesson's `http.Api` and `sql.Row` material is developed in [First-party packages and libraries](first-party-packages.html) and [std-tour](std-tour.html), and you can put a derived API and a derived row type together in the [JSON API capstone](../index.html#capstones).
