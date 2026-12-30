Blood's everyday collections are arrays `[T; N]`, borrowed slices `[T]`, growable lists `Vec<T>`, maps (`Map<K, V>`, `std.OrderedMap<K, V>`), and `Set<T>`.

## Arrays and slices

```blood
fn sum(xs: [u64]) -> u64 {
    let total: u64 = 0
    for x in xs { total += x }
    total
}

let fixed: [u64; 3] = [4, 5, 6]
let dynamic: Vec<u64> = [1, 2, 3]
sum(fixed)           // 15 (auto-borrows)
sum(dynamic[1..])    // 5
```

- Repeated array literals `[0u64; 4]` require `std.Copy` items.
- Slice ranges support open ends: `xs[1..3]`, `xs[..2]`, `xs[1..]`, `xs[..]`.
- Copy a slice to own it with `.to_vec()`.
- `for x in xs` borrows, `for x in mut xs` edits in place, `for x in move xs` consumes a `Vec`.

## `Vec<T>`

```blood
let v: Vec<u64> = Vec.with_capacity(4)
v.push(30)
v.push(10)
v.sort()                 // [10, 30]
v.sort_by { a, b => Ord.cmp(b, a) }  // [30, 10]
let last = v.try_pop()   // .Some(10)
v.clear()                // len 0, keeps capacity
```

Constructors: `Vec.new<T>()`, `[]` (typed slot), `Vec.with_capacity<T>(n)`, `Vec.filled<T>(n, move x)`, `Vec.from_fn(n, f)`.

| Call | Result | Notes |
| --- | --- | --- |
| `v[i]` | borrow of `T` | Traps `bounds_check`; no clone |
| `v.get(i)` | `T fails { NotFound }` | Clones on hit |
| `v.get_view(i)` | `Option<view T>` | Borrows; no clone, no failure |
| `v.get_cloned(i)` | `Option<T>` | Clones on hit |
| `v.pop()` / `v.try_pop()` | `T fails { NotFound }` / `Option<T>` | Removes last item |
| `v.slice(from, to)` | `Vec<T>` | New owned copy of range |
| `v.view_of()` / `v.view_of_mut()` | `[T]` | Borrow whole vector |
| `v.slice_mut(from, to)` | `[T]` | Mutable borrow of range |

- `push`, `insert`, `append_move`, and `Map.insert` take values by `move`.
- Moving out by index (`move v[i]`) fails with `move_from_index`. Use `v.replace(i, move x)`, `v.take(i)`, `std.mem.replace`, or `std.mem.take`.
- `clear()` keeps allocated capacity (`cap()`). Use `reserve(spare)`, `truncate(len)`, or `try_push` (returns `Result<(), T>` without growing).

## `Map<K, V>` and `std.OrderedMap<K, V>`

```blood
let counts: Map<str, u64> = Map.new()
counts.insert("red", 2)
counts.insert("green", 3)

let r = counts.get_view("red")   // Option<view u64>, no clone
let g = counts.get("green") ?? 0 // 3 (clones)
counts.for_each { k, v => /* ... */ }

counts.remove("red")             // swaps last entry in (changes order)
counts.shift_remove("green")     // preserves order, O(n)
```

- Requires `K: std.Eq + std.Hash` (plus `V: std.Clone` for cloning lookups).
- Empty maps use `Map.new<K, V>()`, `Map.with_capacity<K, V>(n)`, or `[]` in a typed slot.
- `Map` has no `std.Iter` (`for x in m` is rejected). Use `m.for_each`, `m.for_each_mut`, `m.keys_view()`, `m.values_view()`, `m.entries()` (clones), or `m.into_entries(move m)`.
- On `Map<str, V>`, `get_view_str`, `get_cloned_str`, `contains_str`, and `contains_bytes` probe borrowed keys without cloning.
- `std.OrderedMap<K, V>` (not in prelude) preserves first-insertion order even across `remove`.

:::trap Unseeded hashing
`Map`, `Set`, and `OrderedMap` use deterministic, unseeded hashes. For untrusted keys, use `std.SecureMap<K, V>`.
:::

## `Set<T>`

```blood
let tags: Set<str> = ["ui", "perf"]
let added = tags.insert("ui")   // false (already present)
let has = tags.contains("perf") // true
for tag in tags.items_view() { /* borrowed */ }
```

- `Set<T>` wraps `Map<T, ()>` and lives in the prelude.
- Iterate with `items_view()` or `for_each` (`for x in tags` is rejected). Use `items()` to clone into a `Vec<T>`, `retain` to filter in place, and `shift_remove` to keep order.

:::exercise Deduplicate in order
Write `pub fn unique(values: [u64]) -> Vec<u64>` keeping first-seen order using `Set<u64>` and `Vec<u64>`. Test `[3, 1, 3, 2, 1]` -> `[3, 1, 2]`.

:::answer Show the code
```blood
pub fn unique(values: [u64]) -> Vec<u64> {
    let seen: Set<u64> = Set.new()
    let out: Vec<u64> = []
    for value in values {
        let n: u64 = value
        if seen.insert(n) { out.push(n) }
    }
    out
}

test "unique" {
    assert unique([3u64, 1, 3, 2, 1]) == [3, 1, 2]
}
```
:::
:::

## What comes next

Continue with [Text and Unicode](text-unicode.html), [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html), or [Clones and the clone ladder](clones-clone-ladder.html).
