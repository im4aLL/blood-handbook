Blood has no import statements. What connects code across files is the namespace declared inside each file and the visibility written on each item. Once you understand those two mechanisms, splitting a package into files and folders becomes mechanical, and the compiler can tell you exactly which file, namespace, or package is allowed to touch a definition.

This lesson covers namespace blocks, dot paths and `@prelude` names, the precise `pub` and `priv` rules for items, methods, and fields, constructors and doc comments, and a working example spread across several files.

## Namespaces and files

Each `.blood` file belongs to one package. Inside a file, a `namespace a.b` line applies until the next `namespace` line or the end of the file, so you can declare more than one namespace block in a single file if that keeps related code together. Namespaces are dotted. Omit the trailing semicolon.

```blood title="cart.blood"
namespace shop.cart

/// A line item in the cart.
pub struct Line {
    priv sku: str
    pub qty: u64 = 1
}

/// A method because the first parameter is a Line.
pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}
```

Every statement sits on its own line, and empty blocks are written `{}`. Comments are `//` for ordinary notes and `///` above a definition for documentation. C-style `/* ... */` comments are refused.

The namespace is not tied to the folder layout. A file's location decides which package owns it, while its `namespace` line decides the qualified path callers use. A namespace may span several files in the same package (the example later in this lesson does exactly that), and one file may switch namespaces midway.

## Dot paths and prelude names

There are no imports, so every name is either a qualified dot path or a bare `@prelude` name:

- Use a dot path for anything outside the current namespace, such as `shop.cart.Line`, `std.text.join`, or `shop.catalog.price_of`.
- Never write `::`; Blood uses dots everywhere.
- `@prelude` marks widely used standard types and traits so they resolve bare. Common examples are `Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Malformed`, `Arena`, `Shared`, `Mutex`, `Atomic`, and the traits `Eq`, `Ord`, `Hash`, `Show`, `Default`, `Copy`, `Clone`, `Discard`, `Storable`, `Portable`, and `Shareable`.
- Other `std` items still need their package path. `Vec` is bare, but joining strings is `std.text.join`; `Option` is bare, but parsing is `std.num.parse_u64`.

The package a file belongs to does not rename its namespaces. Two packages can each declare `namespace shop.cart`, and each gets its own package-local declarations. Public names must still be unique across packages, and a package cannot reach another package's private names by declaring the same namespace.

Local variables may shadow top-level names, and `Left.get` and `Right.get` are different names even when both types are in scope.

## Visibility: pub, priv, and bare items

Write `pub` on an item or field to export it. Write `priv` to keep it internal. Leaving visibility off currently makes the item public, but do not rely on that: new exports should say `pub` and new local helpers should say `priv`.

The rules differ between items and fields:

| Declaration | Where it is visible |
|---|---|
| `pub fn`, `pub struct`, `pub const`, `pub type`, `pub enum` | Everywhere, including other packages, usually through the qualified path. |
| `priv fn helper`, `priv const`, `priv type` | In its own file, and by its bare name in other files of the same namespace and package. The qualified spelling `p.helper()` works only in the declaring file unless a public declaration provides it. |
| `priv fn Line.total` (a method) | Only in the file that declares it, even for `line.total()`. |
| `pub` struct field | Everywhere the struct is visible. |
| `priv` struct field, read | Anywhere in the declaring package, including other namespaces in that package. |
| `priv` struct field, write or build | Only in the declaring package and the exact same namespace: construction, struct update `..old`, destructuring patterns, assignment, and `mut` borrows all stay at home. |
| No modifier | Public today (packages and fields); the planned `pub`-only rule will make bare top-level items package-private and bare fields namespace-private. |

A `priv` field therefore needs a public constructor in its home namespace if callers in other namespaces or packages must build the type. `Line.new` in the example plays that role. Code outside `shop.cart` can read `line.sku` when it is in the same package, but it cannot construct `shop.cart.Line { ... }`, cannot write `..line` in an update, and cannot destructure it to extract `sku`.

Each package can declare a qualified name such as `p.helper` only once, whether the declaration is `pub`, `priv`, or bare. Moving a declaration between files or changing its visibility does not make a second declaration legal; rename one side if you need two.

:::trap Omitted visibility is not private

Bare top-level items still parse as public in 0.0.27, and bare struct fields are readable and writable more widely than `priv` fields. That is temporary compatibility behavior. Mark exports `pub`, mark hidden helpers and fields `priv`, and expect the compiler to tighten bare declarations in a later release.

:::

## Methods, constructors, and documentation

A `T.f` declaration whose first parameter has type `T` is a method. Callers use dot syntax, and the dot receiver supplies `mut` or a borrow automatically:

```blood title="Line methods"
pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}

pub fn Line.new(sku: str, qty: u64) -> Line {
    Line { sku: sku.clone(), qty }
}
```

By convention, constructors are `T.new`, validated constructors are `T.from_*`, and resource-opening constructors are `T.open`. A helper that belongs to one type but does not take it as the first parameter uses a companion name such as `Line.Kind` or `Line.describe`. The [naming guide](https://github.com/anomalyco/blood/blob/main/docs/guide/naming.md) explains the full vocabulary.

Visibility applies to methods like any other item. A `pub fn Line.total` is callable from any file and package that can see `Line`. A `priv fn Line.total` is callable only in its declaring file, and even `line.total()` from another file fails.

Documentation comments sit directly above the declaration they describe and use `///`. `blood show --docs shop.cart.Line` prints the stripped docs and `blood show --sig shop.cart.Line` prints the signature header. Ordinary `//` comments stay out of the docs.

## A multi-file example

Run `blood new shop --lib`, delete the generated `lib.blood`, and keep the generated `package.blood`. The manifest already matches the one shown first; then add the four source and test files that follow it.

```blood title="package.blood"
Package {
    name: "shop"
    version: "0.1.0"
}
```

```blood title="cart.blood"
namespace shop.cart

/// A line item in the cart.
pub struct Line {
    priv sku: str
    pub qty: u64 = 1
}

/// Builds a line with an owned SKU.
pub fn Line.new(sku: str, qty: u64) -> Line {
    Line { sku: sku.clone(), qty }
}

/// A method because Line comes first.
pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}

// A flat discount, private to this namespace and package.
priv fn discount(qty: u64) -> u64 {
    if qty > 10 { 10 } else { 0 }
}

pub fn cart_summary(l: Line) -> u64 {
    l.total() - discount(l.qty)
}
```

```blood title="stock.blood"
namespace shop.cart

/// Same namespace in a sibling file: discount resolves by its bare name.
pub fn bulk_total(qty: u64) -> u64 {
    qty * 3 - discount(qty)
}
```

```blood title="catalog.blood"
namespace shop.catalog

/// Another namespace in the same package: uses the public constructor and method.
pub fn price_of(l: shop.cart.Line) -> u64 {
    l.total() * 2
}
```

```blood title="cart_tests.blood"
namespace shop.cart

test "cart lines" {
    let line = Line.new("pen", 4)
    assert line.qty == 4
    assert line.total() == 12
    assert cart_summary(line) == 12
    assert bulk_total(12) == 26
    assert shop.catalog.price_of(line) == 24
}
```

Run `blood check` and `blood test` from the package root. Here is why each part of the example works, and what would not:

- `cart.blood` builds `Line` directly because it declares the private field in the home namespace `shop.cart`. It clones the borrowed `sku` parameter so the field owns its text.
- `stock.blood` is another file in the same package and namespace, so the bare call `discount(qty)` is allowed. Writing `shop.cart.discount(qty)` from `stock.blood` is not allowed because `discount` is private and the qualified spelling belongs to its declaring file.
- `catalog.blood` is in a different namespace of the same package, so it constructs a `Line` through `Line.new` and calls the public method `l.total()`. Building `shop.cart.Line { sku: "pen", qty: 4 }` there would be refused because the field `sku` is private and construction must stay in `shop.cart`.
- `cart_tests.blood` calls `price_of` through its qualified dot path. The same package allows it to read `line.qty` (public) and to use the home-namespace helpers.

:::exercise Add another namespace that reads a private field

Create `audit.blood` with `namespace shop.audit` and a public function `describe(l: shop.cart.Line) -> str` that returns text such as `pen x4 = 12` by reading the private `sku` field and the public `qty` field and calling `total`. Add an assertion for it to the test and run `blood test`. Explain why `audit.blood` can read `l.sku` but cannot construct a `Line` directly.

:::answer Show the file, the assertion, and the rules

```blood title="audit.blood"
namespace shop.audit

pub fn describe(l: shop.cart.Line) -> str {
    "${l.sku} x${l.qty} = ${l.total()}"
}
```

Add this line to the test in `cart_tests.blood`:

```blood title="cart_tests.blood"
assert shop.audit.describe(line) == "pen x4 = 12"
```

Run `blood test` from the package root. `shop.audit` is in the same package as `shop.cart`, so a plain read of the private `sku` field is permitted. Construction, writes, struct updates, and destructuring are restricted more tightly to the field's home namespace `shop.cart`, so `shop.audit` must call `Line.new` to create a line.
:::

:::
## What comes next

You can now organize code across files without imports, choose the right visibility for every item and field, and predict what compiles when a package has several namespaces. Next, learn the types those definitions use in [values, types, and variables](values-types-variables.html), and see the same rules applied to a whole package in [style, naming, and project structure](style-naming-structure.html). The [command-line capstone](capstone-cli.html) puts namespaces and visibility to work in a multi-file application.
