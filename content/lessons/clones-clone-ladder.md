Cloning creates a second owner and is always explicit. Borrow first, move when done, own a view with `.to_owned()` / `.to_vec()`, and clone an owner only when two owners must coexist.

## What `.clone()` copies

`.clone()` is built in: never write `@derive(Clone)` (`derive_attr`) or `impl std.Clone` (`unsupported_type`). Non-linear, non-`@interior_mut` types are structurally `Clone`; generics need `T: std.Clone` or `std.Copy` (else `not_copyable`).

| Receiver | `.clone()` result | Cost |
|---|---|---|
| `Copy` value | Same type | Bitwise load, no alloc |
| Owner (`str`, `Vec`, `buf`, `Map`, `Set`, `Box`) | Independent owner | Copies heap storage (`str` <= 23B inline is free; `Box` deep-copies) |
| `view T` | Still a `view T` | Copies borrow only (even if `T` isn't `Clone`) |
| `[T]` | Still a `[T]` | Copies slice header only |
| `Option<view T>` | `.cloned()` -> `Option<T>` | Allocates owned value |

```blood
let src = "alpha".concat(",beta")
let dup = src.clone()                   // heap copy: new owner
let parts: Vec<view str> = src.split_views(",")
let still_view = parts[0].clone()       // borrow copy only
let owned: str = still_view.to_owned()  // independent owner
```

## The clone ladder

| Rung | Tool | When |
|---|---|---|
| 1. Borrow | Read param, `view`, `v[i]`, `get_view`, `view_of`, `keys_view`, `split_views` | Value is read while source lives |
| 2. Move | `move`, `for x in move xs`, `append_move`, `.into_vec()` | Caller won't use value again |
| 3. Own a view | `.to_owned()`, `.to_vec()`, `.cloned()`, `s[a..b].clone()` | Must outlive source or enter owning container |
| 4. Clone owner | `.clone()` on owner | Two independent owners needed |
| 5. Reuse | `.clear()`, `.truncate(0)`, `with_capacity`, `reserve` | Repeated loop output |

```blood
pub fn split_fields(line: str) -> Vec<str> {
    let out: Vec<str> = []
    for f in line.split_views(",") {
        out.push(f.trim_view().to_owned()) // borrows until final copy
    }
    out
}
```

## `Copy` records instead of clones

```blood
@derive(Copy, Eq, Show)
pub struct Span { start: u32, len: u32 }

let a = Span { start: 8, len: 4 }
let b = a                      // bitwise copy, no .clone()
```

- Every field must be `std.Copy` (else `invalid_copy`). Owners (`str`, `Vec`, `Map`, `Set`, `Box`) are not `Copy`.
- `std.Copy` implies `std.Clone`.

## Zero-RC buffers and hidden clones

On 64-bit hosts, buffers have no hidden RC or copy-on-write: `Vec<T>`/`buf<T>` = 24B, `str` = 24B (23B inline), `Box<T>` = 8B (null niche for `Option<Box<T>>`). Exceptions: atomic-RC linear `Shared<T>`, `Channel<T>`, `Sink<T>`, and `std.sys.Waker` ([Linear types, Box, and Shared](linear-types-box-shared.html)).

| Hidden clone | Prefer |
|---|---|
| `Vec.get(i)` | `get_view(i)`, `v[i]`, or `get_cloned(i)` |
| `Vec.find(pred)` | `find_index(pred)` or `for x in v` |
| `Vec.filter(keep)` | `retain(keep)` or a loop |
| `Vec.slice(v, a, b)` | `v.view_of()[a..b]` or `slice_mut(a, b)` |
| `Map.get`, `lookup*`, `keys`/`values`/`entries` | `get_view`, `get_view_str`, `keys_view`, `values_view`, `for_each`, `into_entries` |
| `OrderedMap.get`, `at_index`, `keys`/`values`/`entries` | `get_view`, `key_view_at`, `value_view_at`, `for_each`, `into_entries` |
| `Set.items()` | `items_view()` or `for_each` |
| `Vec.append_cloned` | `append_move` or `append_copy` |
| `std.json.Value.get` / `.at` | `get_view` / `at_view` |
| `b.to_str()?.clone()` | Drop `.clone()` (`to_str()` already owns) |

- `match move` on implicitly recursive enums deep-clones tails; use `Box<T>` with `.take()` or a `Vec` arena.
- Keys passed to `contains`, `contains_str`, `contains_bytes`, `remove`, and `shift_remove` are borrowed; never clone them.
- Bind an owning `Vec` to a `let` before calling `.view_of()` across calls.

## Reuse and move helpers

```blood
let out: Vec<u64> = Vec.with_capacity(16)
out.push(1)
out.clear()                              // len = 0, keeps capacity

let slot: str = "old".clone()
let prev = std.mem.replace(mut slot, "new".clone()) // prev == "old"
```

- Struct update `Row { n: 6, ..old }` moves non-`Copy` fields instead of cloning.
- Avoid `Vec.remove(0)` in loops; use `std.VecDeque.pop_front` or a cursor.
- Audit `.clone()` calls and check copies with `buffer_copies()` and `@budget` ([performance](performance-bench-profiling.html)).

:::exercise Remove unnecessary clones
Rewrite `labels` so it clones only the final strings stored in the returned `Vec<str>`:

```blood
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
Removes `filter`'s cloning allocation and the per-item `picked[i].clone()`.
:::
:::

## Next

Continue with [Linear types, Box, and Shared](linear-types-box-shared.html).
