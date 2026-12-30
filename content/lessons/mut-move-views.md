Borrowing is the default in Blood. When a callee mutates or consumes a parameter, the signature says `mut` or `move` and the call site repeats it.

## The call site repeats the keyword

| Parameter | Meaning | Call site |
|---|---|---|
| `v: Vec<u64>` | Read borrow | `f(v)` |
| `mut v: Vec<u64>` | Exclusive write borrow | `f(mut v)` |
| `move v: Vec<u64>` | Takes ownership | `f(move v)` |

```blood
pub fn append(mut d: Draft, line: str) { d.body.push(line.clone()) }
pub fn stash(mut tags: Vec<str>, move tag: str) { tags.push(move tag) }
pub fn archive(move d: Draft) -> str { d.body }

let d = Draft { body: "intro", tags: [] }
append(mut d, " line")
stash(mut d.tags, "draft")   // fresh literal may omit move
archive(move d)              // "intro line"
```

- Dot calls supply `mut` and `move` for the receiver automatically (`d.body.push(...)`, `b.into_inner()`).
- Fresh expressions (literals, constructors, call results, `move`-bound locals) may omit `move`. Passing an existing local without the required keyword is `convention_mismatch`.
- Writing through a read borrow is `cannot_mutate_immutable_borrow`; moving out of one is `moved_read_param`.

:::trap `mut` is not a variable modifier
`let mut` does not exist; locals are already writable. `mut` at a call site grants an exclusive borrow, which conflicts with any live view of that place.
:::

## Views: borrowing without copying

```blood
pub fn tags_of(d: Draft) -> [str] { d.tags.view_of() }
pub fn tag_at(d: Draft, i: u64) -> Option<view str> { d.tags.get_view(i) }

let line = "  hello  "
let trimmed: view str = line.trim_view()     // borrowed
let tail: view str = line[2..7]              // annotate to avoid allocating
let parts: Vec<view str> = line.split_views(" ")
```

| Call | Returns | Behavior |
|---|---|---|
| `v.view_of()` / `v.view_of_mut()` | `[T]` | Whole `Vec<T>` or `buf<T>` as read/write slice |
| `v[i]` | view | Borrows element; traps `bounds_check` |
| `v.get_view(i)` / `v.get_cloned(i)` | `Option<view T>` / `Option<T>` | Borrow / clone on hit |
| `m.get_view(k)` / `m.get_view_str(k)` | `Option<view V>` | Borrow map value (`get_cloned` clones) |
| `m.keys_view()`, `m.values_view()` | `[K]`, `[V]` | Borrowed slices (`values_view_mut` writes) |
| `s.items_view()` | `[T]` | Borrowed slice of set items |

## Owning what a view shows

| You have | You want | Call |
|---|---|---|
| `view T` | still a `view T` | `.clone()` (copies the borrow only) |
| `view T` | owned `T` | `.to_owned()` |
| `[T]` | owned `Vec<T>` | `.to_vec()` |
| `Option<view T>` | owned `Option<T>` | `.cloned()` or `get_cloned(i)` |
| `str` slice | owned `str` | `s[a..b].clone()` or `view.to_owned()` |

```blood
let words: Vec<str> = ["alpha", "beta"]
let w: view str = words[0]
let still_view: view str = w.clone()   // free: still borrows words
let owned: str = still_view.to_owned() // allocates independent str

let nums: Vec<u64> = [3, 1, 2]
let copied: Vec<u64> = nums.view_of()[1..3].to_vec() // [1, 2]
```

## Mutating through views and slices

```blood
let v: Vec<u64> = [1, 2, 3, 4]
let head: [u64] = v.slice_mut(0, 2)
head[0] = 9; head[1] += 10    // v is [9, 12, 3, 4]

for x in mut v { x *= 2 }     // edit in place
```

- `bytes.slice_mut(from, to)` returns a writable `[u8]` over `std.bytes.Bytes`.
- A live `mut` slice locks its source (`live_view` if resized while used). Mutating a `for` loop source inside the body is `aliased_loop_source`.
- Swap/move owned slots without cloning: `std.mem.replace(mut slot, move val)`, `std.mem.take(mut slot)`, `std.mem.swap(mut a, mut b)`, `Vec.replace`, `Vec.take`.

## Returning views

```blood
pub fn pick_view(a: view str, b: view str, first: bool) -> view str from { a, b } {
    if first { a } else { b }
}

pub fn first_line(src: [u8]) -> [u8] {
    src[0..src.find_byte(0, src.len(), '\n')]
}
```

- Returning a view of a local fails with `view_escapes`. Returned views inherit origins from non-`move` parameters (`from { ... }` documents the ceiling and is optional).
- `str`, arrays, `Vec<T>`, and `Bytes` auto-borrow to `[T]` / `[u8]` params (`std.bytes.eq`, `find_byte`, `std.sort.sort_by_key`).

:::exercise One borrowed helper, one owning helper
Write `first_word(s: str) -> view str` without allocating (using `trim_view` and `find`), and `owned_words(s: str) -> Vec<str>` (using `split_views` and `.to_owned()`).

:::answer Show solution
```blood
pub fn first_word(s: str) -> view str {
    let t = s.trim_view()
    t[0..(t.find(" ") ?? t.len())]
}

pub fn owned_words(s: str) -> Vec<str> {
    let out: Vec<str> = []
    for part in s.split_views(" ") {
        out.push(part.to_owned())
    }
    out
}

test "words" {
    assert first_word("  hi there ").to_owned() == "hi"
    assert owned_words("a b c") == ["a", "b", "c"]
}
```
`owned_words` must call `.to_owned()` because `Vec<str>` owns its elements while `split_views` yields `view str`.
:::
:::

## Next

Continue with [Clones and the clone ladder](clones-clone-ladder.html).
