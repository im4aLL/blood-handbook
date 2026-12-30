Blood has four everyday collection shapes: fixed arrays `[T; N]`, borrowed slices `[T]`, owned growable lists `Vec<T>`, and the hashed `Map<K, V>`, `OrderedMap<K, V>`, and `Set<T>`. Access is where ownership shows up: indexing `v[i]` borrows, `get` clones and fails `NotFound`, `get_view` borrows an `Option`, and `get_cloned` clones into an `Option`. This lesson covers those access paths, iteration, sorting, removal order, and capacity reuse so you can pick the shape that matches the data's lifetime.

## Arrays and slices

An array `[T; N]` has a length known at compile time and lives where it is declared. Its literal is `[1, 2, 3]`; a repeated literal `[0u64; 4]` requires a `std.Copy` item, while `Vec.filled` works for any `std.Clone` item.

A slice `[T]` is a borrowed view of a contiguous range. Arrays, `Vec<T>`, and `str` auto-borrow to read `[T]` or `[u8]` parameters without `.view_of()`, and a `mut [T; N]` coerces to `mut [T]`. Slice ranges take open ends: `xs[1..3]`, `xs[..2]`, `xs[1..]`, and `xs[..]`.

```blood
namespace demo.collections

pub fn sum(xs: [u64]) -> u64 {
    let total: u64 = 0
    for x in xs {
        total += x
    }
    total
}

test "arrays and slices auto-borrow" {
    let fixed: [u64; 3] = [4, 5, 6]
    let dynamic: Vec<u64> = [1, 2, 3]
    assert sum(fixed) == 15
    assert sum(dynamic.view_of()) == 6
    assert sum(dynamic[1..]) == 5
    let tail: [u64] = fixed[1..3]
    assert tail.len() == 2 && tail[0] == 5
}
```

Indexing `fixed[i]` or `xs[i]` borrows the item and traps `bounds_check` past the end. To keep a slice beyond the call that borrowed it, copy it with `.to_vec()`. `for x in xs` borrows each item, `for x in mut xs` edits elements in place, and `for x in move xs` consumes a `Vec` and moves its items out; mutating or reassigning the source inside the loop is `aliased_loop_source`.

## Vec: owned growable lists

`Vec<T>` wraps an owned buffer `{ ptr, len, cap }` with no hidden reference counting. Build one with `Vec.new<T>()`, an empty literal `[]` in a typed slot, `Vec.with_capacity<T>(n)`, `Vec.filled<T>(n, move x)`, or `Vec.from_fn(n, f)`. `Vec.filled` repeats one value by cloning it; `Vec.from_fn` calls a closure per index so each slot can own a fresh value.

```blood
test "vec constructors" {
    let empty: Vec<u64> = Vec.new<u64>()
    assert empty.is_empty()
    let filled: Vec<u64> = Vec.filled<u64>(3, 7)
    assert filled == [7, 7, 7]
}
```

```blood
test "vec access, views, and sorting" {
    let v: Vec<u64> = Vec.with_capacity(4)
    v.push(30)
    v.push(10)
    v.push(20)
    assert v.len() == 3 && !v.is_empty()
    assert v.contains(20) && !v.contains(99)

    let first = v.get_view(0)
    if first is .Some(x) {
        assert x == 30
    }
    assert v.get_cloned(1) == .Some(10)
    assert (v.get(0) ?? 0) == 30

    let owned: Vec<u64> = v.slice(1, 3)
    assert owned == [10, 20]

    v.sort()
    assert v == [10, 20, 30]
    v.sort_by { a, b => Ord.cmp(b, a) }
    assert v == [30, 20, 10]

    let mid = v.slice_mut(1, 3)
    mid[0] = 200
    assert v[1] == 200

    assert (v.pop() ?? 0) == 10
    assert v.try_pop() == .Some(200)
    v.clear()
    assert v.is_empty()
    assert v.cap() >= 4
}
```

The access methods have different costs and failure behavior:

| Call | Result | What happens |
|---|---|---|
| `v[i]` | borrow of `T` | Traps `bounds_check` if out of range; never clones |
| `v.get(i)` | `T fails { NotFound }` | Clones the item on a hit; requires `T: std.Clone` |
| `v.get_view(i)` | `Option<view T>` | Borrows in place; no clone, no failure |
| `v.get_cloned(i)` | `Option<T>` | Explicit clone on a hit; `None` past the end |
| `v.pop()` | `T fails { NotFound }` | Removes the last item or fails on an empty vector |
| `v.try_pop()` | `Option<T>` | Non-failing counterpart to `pop` |
| `v.slice(from, to)` | `Vec<T>` | Clones the range into a new owned vector |
| `v.view_of()` | `[T]` | Borrows the whole vector for reading |
| `v.slice_mut(from, to)` | `[T]` | Borrows a mutable range in place |
| `v.view_of_mut()` | `[T]` | Borrows the whole vector mutably |

`Vec.filled` and `Vec.new` need a type from context; write `Vec.filled<u64>(4, 0u64)` or annotate the binding. `sort()` uses `std.Ord` and keeps equal items in order; `sort_by` takes a comparator returning `std.Ordering` and may fail with `E`, so call it with `?` or handle the failure. `std.Ordering.then` composes tie-breaks (`a.key.cmp(b.key).then(a.id.cmp(b.id))`), and `.reverse()` swaps `Less` and `Greater`.

`v.items.slice_mut(from, to)` is the same mutable range view when you are working on a struct field named `items`; on the vector value itself use `v.slice_mut(from, to)` or `v.view_of_mut()`.

## Capacity reuse and ownership on insert

`clear()` drops every item and resets the length to zero while keeping the allocated buffer, so a loop that clears and refills a vector allocates once. `cap()` reports the current capacity, `reserve(spare)` makes room for more items, and `truncate(len)` keeps a prefix. `try_push` returns `Result<(), T>` without growing when the vector is full, leaving the value in the error intact.

```blood
test "clear keeps the vec allocation" {
    let v: Vec<u64> = Vec.with_capacity<u64>(8)
    for i in 0..8u64 {
        v.push(i)
    }
    v.clear()
    assert v.is_empty() && v.len() == 0
    assert v.cap() >= 8
    for i in 0..8u64 {
        v.push(i * 2)
    }
    assert v.len() == 8 && v[7] == 14
}
```

`push`, `insert`, `append_move`, and `Map.insert` are sinks: they store values by `move`. A fresh literal or computed temporary moves directly; a local you are giving up moves with `move value` (or on its last use). A local's last use moves it for free, so you only need `.clone()` when you still need the original. Copying out of an index place is not a move: `move v[i]` is refused with `move_from_index`. Use `Vec.replace(i, move x)` (returns the old value, fails `NotFound` and drops `x` on a miss), `Vec.take(i)` (leaves `std.Default.default()` in the slot), `std.mem.replace`, or `std.mem.take` for owned element swaps.

## Map: keyed storage and order

`Map<K, V>` is a hashed map whose keys and values sit in dense rows beside a SwissTable index. Lookups require `K: std.Eq + std.Hash`; cloning lookups also require `V: std.Clone`. There is no map literal: `[]` in a typed slot builds an empty map, or call `Map.new<K, V>()` / `Map.with_capacity<K, V>(n)`.

```blood
test "map lookup, order, and views" {
    let counts: Map<str, u64> = Map.new()
    counts.insert("red", 2)
    counts.insert("green", 3)
    counts.insert("blue", 1)
    assert counts.len() == 3 && counts.contains("green")
    assert counts.get_view("red") is .Some(_)
    assert (counts.get("red") ?? 0) == 2
    assert counts.get_cloned("green") == .Some(3)
    assert counts.lookup("blue") == .Some(1)

    let keys: [str] = counts.keys_view()
    assert keys[0] == "red" && keys[1] == "green" && keys[2] == "blue"

    let total: u64 = 0
    counts.for_each { _k, v => total += v }
    assert total == 6

    // remove moves the last entry into the hole, so order changes
    assert counts.remove("red") == .Some(2)
    let after_remove: [str] = counts.keys_view()
    assert after_remove[0] == "blue" && after_remove[1] == "green"

    // shift_remove keeps the remaining entries in insertion order
    assert counts.shift_remove("blue") == .Some(1)
    let rest: [str] = counts.keys_view()
    assert rest.len() == 1 && rest[0] == "green"

    let cap_before: u64 = counts.capacity()
    counts.clear()
    assert counts.is_empty() && counts.capacity() == cap_before
}
```

`insert(move k, move v)` sets the value for a key: a new key goes last, an existing key keeps its place and its value is overwritten. `remove(k)` returns `Option<V>` and moves the last entry into the removed slot, so iteration changes; `shift_remove(k)` returns `Option<V>` and keeps the order of the remaining entries at O(n) cost. `get(k)` fails `NotFound` and clones on a hit; `get_cloned(k)` and `lookup(k)` return `Option<V>` with an explicit clone; `get_view(k)` returns `Option<view V>` without copying. On a `Map<str, V>`, `get_view_str`, `get_cloned_str`, `contains_str`, and `contains_bytes` probe borrowed keys without cloning them.

Iterate a map with `m.for_each { k, v => ... }`, `m.for_each_mut { k, mut v => ... }`, `m.keys_view()`, or `m.values_view()`; Map has no `std.Iter`, so `for x in m` is rejected. The view methods return `[K]` and `[V]` slices, so `for key in m.keys_view() { ... }` borrows every key without cloning; `Set.items_view()` works the same way. `entries()` clones every pair into a `Vec<(K, V)>`, while `into_entries(move m)` moves the pairs out in entry order without cloning.

:::trap `Map`, `Set`, and `OrderedMap` are unseeded
Their hash is deterministic and not HashDoS-safe. Use `std.SecureMap<K, V>` for keys from untrusted input, for example `std.SecureMap<T, ()>` as a set. The standard map types suit compiler, CLI, and trusted in-process data.
:::

## OrderedMap and Set

`std.OrderedMap<K, V>` keeps exact first-insertion order even across removals: `remove` tombstones the order position and compacts when holes reach half, so iteration stays in insertion order. Use `std.OrderedMap.new<K, V>()` or `std.OrderedMap.with_capacity<K, V>(n)`; it is not in `@prelude`. `get`, `get_cloned`, `get_view`, `contains`, `for_each`, `for_each_mut`, `key_view_at`, `value_view_at`, and `into_entries` match the Map shapes, while `keys()`, `values()`, `entries()`, `key_at`, and `value_at` return clones and `remove` returns `Option<V>`. Equality is order-sensitive.

`Set<T>` is a prelude wrapper around `Map<T, ()>`. `Set.new<T>()`, `Set.with_capacity<T>(n)`, and typed literals like `let tags: Set<str> = ["ui", "perf"]` build one. `insert` returns `true` when the item was new, `remove` returns whether it was present and may change iteration order, `shift_remove` keeps order, and `contains`, `len`, and `is_empty` answer membership and size. `items()` clones into a `Vec<T>`; `items_view()` borrows `[T]`; `for_each` borrows each item; `retain` filters in place; `clear` empties the set while keeping its table capacity.

```blood
test "ordered map and set" {
    let scores: std.OrderedMap<str, u64> = std.OrderedMap.new<str, u64>()
    scores.insert("ann", 10)
    scores.insert("bob", 20)
    scores.insert("cat", 30)
    assert scores.remove("bob") == .Some(20)
    let keys: Vec<str> = scores.keys()
    assert keys.len() == 2 && keys[0] == "ann" && keys[1] == "cat"
    assert scores.get_view("cat") is .Some(_)
    assert (scores.get("ann") ?? 0) == 10

    let tags: Set<str> = Set.new<str>()
    assert tags.insert("rust")
    assert tags.insert("blood")
    assert !tags.insert("rust")
    assert tags.len() == 2 && tags.contains("blood")
    let items: [str] = tags.items_view()
    assert items[0] == "rust" && items[1] == "blood"
    assert tags.remove("rust")
    assert !tags.contains("rust") && tags.len() == 1
    assert tags.shift_remove("blood")
    assert tags.is_empty()
}
```

Set iteration uses `items_view()` or `for_each` for the same reason as Map: `Set` has no `std.Iter`, so `for x in tags` is rejected.

:::note `get` versus `get_view`
`v.get(i)`, `Map.get(k)`, and `Map.lookup(k)` clone on every hit. When absence is normal and you only read the value, `v.get_view(i)`, `Map.get_view(k)`, or `m.get(k)` inside a `try`/`catch` with `??` is cheaper and more honest about ownership. Use `get_cloned` only when the caller really needs an owned copy.
:::

:::exercise Deduplicate in order
Write `pub fn unique(values: [u64]) -> Vec<u64>` that returns the values in first-seen order without duplicates, using a `Set<u64>` and a `Vec<u64>`. Then write a test with `[3, 1, 3, 2, 1]` expecting `[3, 1, 2]`.

:::answer
```blood
pub fn unique(values: [u64]) -> Vec<u64> {
    let seen: Set<u64> = Set.new()
    let out: Vec<u64> = []
    for value in values {
        let n: u64 = value
        if seen.insert(n) {
            out.push(n)
        }
    }
    out
}

test "unique keeps first-seen order" {
    let input: [u64; 5] = [3, 1, 3, 2, 1]
    let got: Vec<u64> = unique(input)
    assert got == [3, 1, 2]
}
```

`Set.insert` returns `true` for a new item and `false` for a duplicate, so the vector only receives first occurrences. `input` auto-borrows to `[u64]`, and `value` is read as a copied `u64` before the set consumes it.
:::
:::

## What comes next

Next, [Text and Unicode](text-unicode.html) applies the same byte and slice rules to `str`, where offsets count bytes and slicing must land on UTF-8 boundaries. To go deeper on views, moves, and when an owned value is really needed, read [Ownership and borrowing](ownership-borrowing.html) and [Clones and the clone ladder](clones-clone-ladder.html). For raw byte buffers behind `Vec<u8>`, see [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html).
