Blood has no import statements. Files connect through `namespace` declarations and `pub`/`priv` visibility on each item and field.

## Namespaces and files

```blood title="cart.blood"
namespace shop.cart

/// A line item in the cart.
pub struct Line {
    priv sku: str
    pub qty: u64 = 1
}

/// Method because the first parameter is Line.
pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}
```

- A `namespace a.b` line applies until the next `namespace` or EOF (one file can hold multiple namespaces; one namespace can span sibling files).
- Folders decide package ownership, not namespace names.
- Omit trailing semicolons; empty blocks are `{}`. Comments are `//` and `///` (`/* ... */` is refused).

## Dot paths and prelude names

- Qualify anything outside the current namespace with dots (never `::`): `shop.cart.Line`, `std.text.join`, `std.num.parse_u64`.
- `@prelude` names resolve bare: `Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Malformed`, `Arena`, `Shared`, `Mutex`, `Atomic`, `Eq`, `Ord`, `Hash`, `Show`, `Default`, `Copy`, `Clone`, `Discard`, `Storable`, `Portable`, `Shareable`.
- Two packages can share a namespace name with separate package-local declarations; public names must stay unique across packages.
- Locals may shadow top-level names; `Left.get` and `Right.get` are distinct.

## Visibility: pub, priv, and bare items

| Declaration | Visible where |
|---|---|
| `pub fn`, `pub struct`, `pub const`, `pub type`, `pub enum` | Everywhere (usually via dot path). |
| `priv fn helper`, `priv const`, `priv type` | Own file, and bare name in sibling files of the same namespace & package. |
| `priv fn Line.total` (method) | Declaring file only, even for `line.total()`. |
| `pub` struct field | Everywhere the struct is visible. |
| `priv` struct field (read) | Anywhere in the declaring package. |
| `priv` struct field (write / build / update / destructure / `mut` borrow) | Declaring package and exact same namespace only. |
| No modifier | Public today (temporary compatibility); always write `pub` or `priv`. |

- Each package can declare a qualified name like `p.helper` only once regardless of visibility.
- A `priv` field requires a `pub` constructor in its home namespace for callers elsewhere.

:::trap Omitted visibility is not private
In 0.0.27 bare items still parse as public. Always mark exports `pub` and internal helpers/fields `priv`.
:::

## Methods, constructors, and docs

```blood
pub fn Line.new(sku: str, qty: u64) -> Line {
    Line { sku: sku.clone(), qty }
}

pub fn Line.total(l: Line) -> u64 {
    l.qty * 3
}
```

- Conventions: `T.new`, `T.from_*` (validated), `T.open` (resource). Companion helpers without `T` first: `Line.Kind`, `Line.describe`. See the [naming guide](https://github.com/anomalyco/blood/blob/main/docs/guide/naming.md).
- Inspect `///` docs and headers with `blood show --docs shop.cart.Line` and `blood show --sig shop.cart.Line`.

## Multi-file example

```blood title="package.blood"
Package {
    name: "shop"
    version: "0.1.0"
}
```

```blood title="cart.blood"
namespace shop.cart

pub struct Line { priv sku: str, pub qty: u64 = 1 }
pub fn Line.new(sku: str, qty: u64) -> Line { Line { sku: sku.clone(), qty } }
pub fn Line.total(l: Line) -> u64 { l.qty * 3 }
priv fn discount(qty: u64) -> u64 { if qty > 10 { 10 } else { 0 } }
pub fn cart_summary(l: Line) -> u64 { l.total() - discount(l.qty) }
```

```blood title="stock.blood"
namespace shop.cart

pub fn bulk_total(qty: u64) -> u64 {
    qty * 3 - discount(qty)                // bare name works in sibling file
}
```

```blood title="catalog.blood"
namespace shop.catalog

pub fn price_of(l: shop.cart.Line) -> u64 {
    l.total() * 2                          // different namespace: dot path + pub constructor
}
```

- In `stock.blood`, `shop.cart.discount(qty)` is refused because `discount` is `priv` (bare name only).
- In `catalog.blood`, `shop.cart.Line { sku: "pen", qty: 4 }` is refused because `sku` is `priv` (must use `Line.new`).

:::exercise Add another namespace reading a private field
Create `audit.blood` (`namespace shop.audit`) with `pub fn describe(l: shop.cart.Line) -> str` returning `"pen x4 = 12"`. Explain why it can read `l.sku` but cannot construct `Line`.

:::answer Show the file and explanation
```blood title="audit.blood"
namespace shop.audit

pub fn describe(l: shop.cart.Line) -> str {
    "${l.sku} x${l.qty} = ${l.total()}"
}
```

```blood title="cart_tests.blood"
assert shop.audit.describe(line) == "pen x4 = 12"
```

`shop.audit` is in the same package as `shop.cart`, so reading `l.sku` is allowed. Construction, writes, updates, and destructuring are restricted to `shop.cart`, so it must call `Line.new`.
:::
:::

## What comes next

Next: [values, types, and variables](values-types-variables.html), [style, naming, and project structure](style-naming-structure.html), and the [command-line capstone](capstone-cli.html).
