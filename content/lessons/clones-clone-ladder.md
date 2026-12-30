Cloning is how Blood makes a second owner, and it is always explicit. `.clone()` is built into the language, `@derive(Copy)` handles bitwise records, and the rest is a short ladder: borrow first, move when the caller is done, own what a view shows with `.to_owned()` or `.to_vec()`, and clone an owner only when two independent owners must exist.

This lesson explains what `.clone()` actually copies for each type, why views and slices clone their reference instead of their contents, how the zero-RC buffer layout keeps costs predictable, and how to spot hidden clones in library calls and replace them with borrowing or moving methods.

## What .clone() copies

`.clone()` is built in and never derived or implemented. Do not write `Clone` in `@derive(...)` and do not write `impl std.Clone`; both are refused (`derive_attr` and `unsupported_type`). `std.Clone` is decided structurally: a non-linear type without interior mutability is `Clone` when all of its parts are `Clone`. A `linear` type or an `@interior_mut` type is never `Clone`, and neither is a `mut` reference. Views and slices are the borrowing exception: a `view T` or `[T]` is `Clone` even when `T` is not, because the clone copies only the reference or slice header; for example, `[std.cell.Cell<u64>]` is `Clone`. Inside generic code, a type parameter `T` needs a `std.Clone` or `std.Copy` bound before you can call `.clone()` on it; without one the error is `not_copyable`.

What the call costs depends on what you call it on:

| Receiver | `.clone()` result | Cost |
|---|---|---|
| `Copy` value of a `@derive(Copy)` record | Another value of the same type | One bitwise load, no allocation |
| Owner (`str`, `Vec<T>`, `buf<T>`, `Map`, `Set`, `Box<T>`) | Independent owner of the same type | Copies the heap storage; `Box` deep-copies the boxed value |
| `view T` (for example `view str`) | Still a `view T` | Copies the borrow; it does not make an owner |
| `[T]` slice | Still a `[T]` | Copies the slice header; it does not copy the elements |
| `Option<view T>` | `.cloned()` gives `Option<T>` | Allocates owned values; `.cloned()` is on `std.Option` |

For inline or static `str` values, a clone is free: text of 23 bytes or fewer lives inside the 24-byte `str` inline, and a static literal is never freed. Heap text and heap containers are where `.clone()` allocates and copies.

```blood title="src/clones.blood"
namespace app

pub struct Order { customer: str, total: u64 }

test "owner clone copies, view clone borrows" {
    let source = "alpha".concat(",beta")
    let duplicate = source.clone()
    assert duplicate == source

    let parts: Vec<view str> = source.split_views(",")
    let first: view str = parts[0]
    let still_a_view: view str = first.clone()
    let owned: str = still_a_view.to_owned()
    assert owned == "alpha"

    let owned_parts: Vec<str> = []
    for part in parts {
        owned_parts.push(part.to_owned())
    }
    assert owned_parts.len() == 2
    assert owned_parts[1] == "beta"
}

test "cloning a Vec of views keeps views, not text" {
    let line = "one two".clone()
    let words: Vec<view str> = line.split_views(" ")
    let copied: Vec<view str> = words.clone()
    assert copied.len() == 2
    assert copied[0].to_owned() == "one"
}

test "get_view borrows and get_cloned owns" {
    let orders: Vec<Order> = [
        Order { customer: "Acme", total: 45 },
        Order { customer: "Beacon", total: 180 },
    ]
    let borrowed: Option<view Order> = orders.get_view(1)
    assert borrowed.is_some()
    let owned: Option<Order> = borrowed.cloned()
    assert owned.is_some()
}
```

`source.split_views(",")` returns `Vec<view str>` pointing into `source`; cloning that vector with `.clone()` duplicates the vector of borrows and still points into `source`. To build a `Vec<str>` of owned text, copy each part with `.to_owned()` (or `w.clone()` when `w` is an owned `str`). `Option<view T>.cloned()` is the same idea for one value, and `Vec.get_cloned(i)` is the explicit one-clone accessor; `get_view(i)` and `get_view(k)` on maps borrow instead.

For a slice expression, the rule follows the type you are storing. A `str` slice you intend to keep in a `Vec<str>` or a struct field is written `s[a..b].clone()` (or `view.to_owned()` when the slice is already a `view str`). A `[T]` slice you intend to keep is written `slice.to_vec()`. A `view str` kept as a local should stay a `view str`; writing `let tail: view str = s[a..b]` is what avoids a needless owned copy in the first place.

## The clone ladder

Use the cheapest rung that satisfies the code. In order:

| Rung | Tool | When |
|---|---|---|
| 1. Borrow | Read parameter, `view`, `v[i]`, `get_view`, `get_view_str`, `view_of`, `view_of_mut`, `keys_view`, `items_view`, `split_views` | The value is read during a call or a short scope and the source stays alive. |
| 2. Move | `move` at the parameter and call site, `for x in move xs`, `Vec.append_move`, `.into_vec()` | The caller will not use the value again. The last use of a local already moves it for free. |
| 3. Own a view | `.to_owned()` on `view T`, `.to_vec()` on `[T]`, `.cloned()` on `Option<view T>`, `s[a..b].clone()` for a `str` slice | The value must outlive its source or be stored in an owning container. |
| 4. Clone an owner | `.clone()` on `str`, `Vec`, `Map`, `Set`, `Box`, a struct holding them | Two independent owners must exist at the same time. |
| 5. Reuse | `.clear()`, `.truncate(0)`, `Vec.with_capacity`, `v.reserve(spare)`, `Bytes.clear()` | A loop builds the same output every round. Keep the capacity and refill it. |

The ladder matters because rungs 3 and 4 look similar in source and cost very different amounts. Calling `.clone()` on a `Vec` of 10,000 `str` values clones the vector spine and every string. Iterating the vector by read borrow and calling `.to_owned()` only on the strings you keep copies exactly what you need. Calling `.get_view(i)` in a loop copies nothing.

A worked example is reading a line of text and keeping only the fields you need:

```blood
pub fn split_fields(line: str) -> Vec<str> {
    let fields: Vec<view str> = line.split_views(",")
    let out: Vec<str> = []
    for f in fields {
        out.push(f.trim_view().to_owned())
    }
    out
}
```

Every part of the line stays a borrow until `to_owned()`; `trim_view` narrows the borrow without allocating, and only the final owned copy enters `out`.

## Copy records instead of clones

Small records should copy. `@derive(Copy)` makes a struct or enum bitwise-copyable, so assigning it, passing it by value, and storing it in a vector never allocate and never require `.clone()`. The bound is structural: every field must meet `std.Copy`. Primitive numbers and `bool` copy; another `@derive(Copy)` record or enum copies; views and slices copy their reference header; `str`, `Buf`, `Vec`, `Map`, `Set`, and `Box` do not.

```blood title="src/spans.blood"
namespace app

@derive(Copy, Eq, Show)
pub struct Span { start: u32, len: u32 }

test "copy records need no clone" {
    let a = Span { start: 8, len: 4 }
    let b = a
    assert a == b
    let spans: Vec<Span> = [a, b]
    assert spans.len() == 2
}
```

If a field is an owner, `@derive(Copy)` fails with `invalid_copy` and names the field. Drop `Copy` from the derive and clone deliberately where two owners are required. In generic code, bound by `T: std.Copy` when the body can copy bits, or `T: std.Clone` when it may clone heap owners; `std.Copy` implies `std.Clone`, so a `Copy` type can use `.clone()` too, at bitwise cost.

:::tip Copy is for small values
A `Span`, a pointer-sized handle, or a small coordinate pair is a good `Copy` record. A record with a `str` or `Vec` field is not: those own heap storage, so copying them bitwise would create two owners of one allocation. Let them be affine and move them, or clone at the two places that truly need independent storage.
:::

## Zero-RC buffers and hidden clones

Blood's buffers are compact and have no hidden reference counting or copy-on-write. On 64-bit hosts:

| Type | Size | Notes |
|---|---|---|
| `buf<T>` / `Vec<T>` | 24 bytes | `{ ptr, len, cap }`. One owner; `.clone()` duplicates the heap block. |
| `str` | 24 bytes | Up to 23 bytes inline; longer text is on the heap. Static literals are never freed. |
| `Box<T>` | 8 bytes | 4 on 32-bit. One owner; null niche makes `Option<Box<T>>` the same size; `.clone()` deep-copies. |
| `Map<K, V>` / `Set<T>` | Header of buffers plus a growth counter | One owner; `.clone()` duplicates keys and values. |

`Shared<T>`, `Channel<T>`, `Sink<T>`, and `std.sys.Waker` are the exceptions that use atomic reference counts; the `Shared`, `Channel`, and `Sink` handles are linear and covered in [Linear types, Box, and Shared](linear-types-box-shared.html). Recursive enum cells are headerless and uniquely owned, and `.clone()` deep-copies them. Slices and views do not keep a buffer alive: a `view str` or `[T]` points into storage its lender owns, and the loan ends at the holder's last use.

Hidden clones come from library methods that clone under a short name. The main ones in 0.0.27 are:

| Call | Hidden clone | Prefer |
|---|---|---|
| `Vec.get(i)` | Clones the element on a hit | `v.get_view(i)`, `v[i]`, or `get_cloned(i)` when owning |
| `Vec.find(pred)` | Clones the first match | `v.find_index(pred)` or `for x in v` |
| `Vec.filter(keep)` | Clones every kept item into a new `Vec` | `v.retain(keep)` in place, or a loop |
| `Vec.slice(v, a, b)` | Allocates and clones items into a new `Vec` | `v.view_of()[a..b]` or `v.slice_mut(a, b)` |
| `Map.get`, `Map.lookup*` | Clones the value on a hit | `m.get_view(k)`, `m.get_view_str(key)` |
| `Map.keys/values/entries` | Clones into new vectors | `keys_view`, `values_view`, `for_each`, `into_entries` |
| `OrderedMap.get`, `at_index`, `keys`, `values`, `entries` | Clones keys or values | `get_view`, `key_view_at`, `value_view_at`, `for_each`, `into_entries` |
| `Set.items()` | Clones into a new `Vec` | `items_view()` or `for_each` |
| `Vec.append_cloned(mut v, more)` | Clones every item of `more` | `append_move(mut v, move more)` or `append_copy` |
| `std.json.Value.get` / `.at` | Clones the matched subtree | `Value.get_view` / `Value.at_view` |
| `b.to_str()?.clone()` | `to_str()` already returns owned text | Drop the `.clone()` |

A few more clone traps are worth memorizing:

- `match move` on an implicitly recursive enum (such as `enum List { Empty, Node { value: u64, next: List } }`) deep-clones every extracted tail. Use an explicit `Box<T>` with `.take()`, or a `Vec` index arena.
- Cloning a field through a `get_view` borrow in generic code can fail with `view_escapes` or `moved_read_param`; use `Vec.get_cloned(i)` and destructure the owned value, or index the element directly.
- Keys passed to `contains`, `contains_str`, `contains_bytes`, `remove`, and `shift_remove` are already borrowed; cloning them adds an allocation for nothing.
- `v[i]`, `v[i].field`, and `for x in v` never produce an owner. They stay views until their last use; if you need to break the loan before mutating the container, clone the one field you need.
- Binding a temporary `.view_of()` slice across calls can cut the borrow short; bind the owning `Vec` to a `let` first so the view stays tied to a live binding.

```blood title="src/audit.blood"
namespace app

pub struct Row { name: str, qty: u64 }

/// Copies one string per row, because the result owns its names.
pub fn names(rows: Vec<Row>) -> Vec<str> {
    let out: Vec<str> = []
    for r in rows {
        out.push(r.name.clone())
    }
    out
}

/// Borrows the first row instead of cloning it for a fallback.
pub fn first_qty(rows: Vec<Row>) -> u64 {
    match rows.get_view(0) {
        .Some(r) => r.qty,
        .None => 0,
    }
}

test "names owns, first_qty borrows" {
    let rows: Vec<Row> = [
        Row { name: "bolt", qty: 2 },
        Row { name: "nut", qty: 9 },
    ]
    let got = names(rows)
    assert got == ["bolt", "nut"]
    assert first_qty(rows) == 2
}
```

`first_qty` never clones a row: `rows.get_view(0)` borrows the element as `Option<view Row>`, and reading `r.qty` copies a `u64`. `names` must clone `r.name` because the returned `Vec<str>` owns its strings; the loop itself only borrows each row.

## Moves, reuse, and a clone audit

Before adding a clone, ask whether the old binding is used later. If not, let the last use move it for free: pass `move v` into a function that stores or consumes it, use `for x in move v` when iterating consumes the vector, and prefer `Vec.append_move(mut dst, move src)` over `append_cloned`. `b.into_vec()` and `Bytes.from_vec(move v)` transfer byte storage without copying. When a struct is updated, `Row { n: 6, ..old }` moves the non-`Copy` fields out of `old` instead of cloning them.

For repeated output, keep the allocation and reset the length: `v.clear()` and `v.truncate(0)` keep capacity, `Vec.with_capacity(n)` reserves up front, `v.reserve(spare)` grows once, and `std.bytes.Bytes` is the buffer for hot byte output. Avoid `Vec.remove(0)` in a loop because it shifts the rest; use `std.VecDeque.pop_front`, a cursor, or `for x in move v`. For slot updates, `std.mem.replace(mut slot, move value)` and `std.mem.take(mut slot)` swap owners in place with no clone, and `Vec.replace` / `Vec.take` do the same by index.

```blood title="src/reuse.blood"
namespace app

test "clear keeps capacity for the next round" {
    let out: Vec<u64> = Vec.with_capacity(16)
    out.push(1)
    out.push(2)
    let cap = out.cap()
    out.clear()
    assert out.len() == 0
    assert out.cap() >= cap
    out.push(3)
    assert out[0] == 3
}

test "move out and replace a slot" {
    let slot: str = "old".clone()
    let previous = std.mem.replace(mut slot, "new".clone())
    assert previous == "old"
    assert slot == "new"
}
```

A quick audit method for an unfamiliar file: find every `.clone()`, classify it as a `Copy` value (drop it), a view becoming owned (keep `.to_owned()` or `.to_vec()` and consider whether the owner really needs it), or an owner duplicated (check whether the first owner is dead afterwards; if so, replace the clone with a move). Then check the hidden-clone table for `get`, `filter`, `find`, `keys`, `values`, `entries`, and `items` calls. The [performance lesson](performance-bench-profiling.html) covers how to measure the remaining copies with `buffer_copies()` and `@budget` budgets.

:::exercise Remove the unnecessary clones
This function compiles but makes three copies it does not need. Rewrite it so it clones only the final strings that must be owned, and explain each change.

```blood
namespace app

pub struct Row { name: str, qty: u64 }

pub fn labels(rows: Vec<Row>) -> Vec<str> {
    let picked: Vec<Row> = rows.filter { r => r.qty > 0 }
    let out: Vec<str> = []
    for i in 0..picked.len() {
        let row = picked[i].clone()
        out.push(row.name.clone())
    }
    out
}
```

:::answer Show solution
`filter` clones every kept row into a new vector, `let row = picked[i].clone()` clones the row again, and `picked` is a new owner. Borrow rows instead and clone only the name that enters the returned `Vec<str>`:

```blood
pub fn labels(rows: Vec<Row>) -> Vec<str> {
    let out: Vec<str> = []
    for row in rows {
        if row.qty > 0 {
            out.push(row.name.clone())
        }
    }
    out
}

test "labels" {
    let rows: Vec<Row> = [
        Row { name: "bolt", qty: 2 },
        Row { name: "spare", qty: 0 },
        Row { name: "nut", qty: 9 },
    ]
    assert labels(rows) == ["bolt", "nut"]
}
```

The loop borrows each row from `rows`; `row.name.clone()` is the one copy that survives because the returned vector must own its strings. If the caller did not need `rows` afterwards, passing `move rows` and consuming the vector would still work; either way no `Row` itself is cloned.
:::
:::

## What comes next

You can now pick the right rung of the ladder: borrow with views and `get_view`, move at the last use, own with `.to_owned()` or `.to_vec()`, clone only for two real owners, and reuse buffers instead of reallocating each round. [Linear types, Box, and Shared](linear-types-box-shared.html) shows how `linear` values change the rules by requiring explicit consumption, and how `Box` and `Shared` handle recursion and shared ownership without hidden clones.
