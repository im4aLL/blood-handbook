Borrowing is the default, so most functions take read borrows and return borrowed views. When a callee needs to change a value, store it, or consume it, the signature says so with `mut` or `move`, and the call site repeats that keyword. Views (`view T`, `[T]`, and slice expressions) let you read storage without copying, while `.to_owned()` and `.to_vec()` turn a view into an owner at the point you actually need one.

This lesson connects the three pieces: how signatures and call sites agree, how views flow through parameters, locals, containers, and returns, where mutation through slices is allowed, and how to call `std` helpers that take views without cloning.

## The call site repeats the callee's keyword

Every function parameter has one of three conventions, and the call site must match the callee's signature:

| Parameter | How the callee uses the value | Call site |
|---|---|---|
| `v: Vec<u64>` | Reads it through a borrow | `f(v)` |
| `mut v: Vec<u64>` | Writes it in place | `f(mut v)` |
| `move v: Vec<u64>` | Takes ownership | `f(move v)` |

The signature is the source of truth. If a function stores an argument in a field or pushes it into a container, the parameter must be `move`. Its callers then write `move x` for an existing local, or `.clone()` when they still need their copy:

```blood title="src/draft.blood"
namespace app

pub struct Draft { body: str, tags: Vec<str> }

pub fn append(mut d: Draft, line: str) { d.body.push(line.clone()) }

pub fn stash(mut tags: Vec<str>, move tag: str) { tags.push(move tag) }

pub fn archive(move d: Draft) -> str { d.body }

test "call sites repeat the written convention" {
    let d = Draft { body: "intro", tags: [] }
    append(mut d, " line")
    stash(mut d.tags, "draft")
    assert d.tags.len() == 1
    assert archive(move d) == "intro line"
}
```

Two details make this predictable in practice:

- A dot call supplies the receiver's `mut` borrow itself. `d.body.push(line.clone())` writes through `d` without writing `mut` on the receiver; the `mut` came from the `Draft` parameter. A companion call on the same method still writes it (`append(mut d, ...)`). A `move` receiver is also taken from the receiver place by a dot call, so `b.into_inner()` on a local `Box<T>` consumes the box without an extra `move b`.
- A fresh or owned expression can leave out `move` at a `move` parameter. Literals, constructor calls, call results, block tails, and values already bound by `move` (a `move` parameter or a `for x in move xs` item) are ready to hand over, so `d.tags.push("draft")` and `v.push(1)` are accepted. Passing an existing local binding without `move` is `convention_mismatch` with the fix "write `move` on it, or `.clone()` it". Passing an existing local to a `mut` parameter without `mut` is always `convention_mismatch`.

The compiler synthesizes the rest of the diagnostics from the same table: a write through a read borrow is `cannot_mutate_immutable_borrow`, moving out of a read parameter is `moved_read_param`, and passing a value the callee does not write as `mut` is `convention_mismatch` ("the callee only reads it: drop `move`/`mut`").

When you change a signature, update every call site in the same edit. The compiler reports each stale call with the callee's slot and both conventions, so the fix is mechanical rather than a search for hidden copies.

:::trap Mut is not a property of the variable
A `let` binding is already writable; `let mut` does not exist. Writing `mut` at a call site does not make the callee borrow exclusively by accident, and it does not copy the argument. It tells the checker that the callee has an exclusive borrow of that place, which is why a live view of the same place conflicts with the call.
:::

## Views: borrowing without copying

A view is a read-only borrow. Three forms show up in signatures and locals:

- `view T` names a borrow of a `T` you can store, return, or pass to an operator that expects the view type. `view str` is the common one.
- `[T]` is a slice view over contiguous storage: `Vec<T>`, `buf<T>`, an array `[T; N]`, or `std.bytes.Bytes`. A `mut [T]` slice allows writes.
- A place read (`let w = v[i]`, `let n = d.body`) is a borrow whose loan ends at its last use, even though you did not write `view` on it.

The standard accessors make borrowing explicit:

| Call | Returns | Behavior |
|---|---|---|
| `v.view_of()` | `[T]` | The whole `Vec<T>` or `buf<T>` as a read-only slice, no copy. |
| `v.view_of_mut()` | `[T]` | The whole buffer as a mutable slice (mutates in place when unique). |
| `v[i]` | view of element | Borrows the element and traps `bounds_check` when out of range. |
| `v.get_view(i)` on `Vec<T>` | `Option<view T>` | Borrows on a hit, `.None` past the end; no clone. |
| `v.get_cloned(i)` on `Vec<T>` | `Option<T>` | Explicit clone on a hit. |
| `m.get_view(k)` | `Option<view V>` | Borrows a map value; `get_view_str` is the `Map<str, V>` spelling. |
| `m.keys_view()` | `[K]` | Keys in insertion order as a borrowed slice. |
| `m.values_view()` | `[V]` | Values as a borrowed slice; `values_view_mut` writes them. |
| `s.items_view()` | `[T]` | Set items as a borrowed slice. |
| `m.get_cloned(k)` | `Option<V>` | Explicit clone on a hit. |

```blood title="src/borrowing.blood"
namespace app

pub struct Draft { body: str, tags: Vec<str> }

pub fn tags_of(d: Draft) -> [str] { d.tags.view_of() }

pub fn tag_at(d: Draft, i: u64) -> Option<view str> {
    d.tags.get_view(i)
}

test "borrow elements and map values" {
    let d = Draft { body: "intro", tags: ["a", "b"] }
    let tags = tags_of(d)
    assert tags.len() == 2
    assert tag_at(d, 0).cloned() == .Some("a")

    let counts: Map<str, u64> = Map.new()
    counts.insert("a", 1)
    counts.insert("b", 2)
    let keys: [str] = counts.keys_view()
    assert keys.len() == 2
    let first: Option<view u64> = counts.get_view("a")
    assert first.cloned() == .Some(1)

    let set: Set<u64> = Set.new()
    set.insert(4)
    assert set.items_view().len() == 1
    assert set.items_view()[0] == 4
}
```

`tags_of` returns `[str]`, a slice of the borrowed parameter. The checker records that the result points into `d`, so callers keep `d` alive and unchanged while the slice is live; no lifetime annotation is needed. `tag_at` uses `Vec.get_view` and returns `Option<view str>`, which is also tied to `d`. Slices you already hold are indexed directly (`tags[0]`, which traps `bounds_check` past the end); `std.text.get_view(s, from, to)` is the bounded range accessor for `str`.

For string slices, annotate when you want the zero-allocation borrow: `let tail: view str = s[a..b]`. Without the expected `view str` type, the expression synthesizes an owned `str`, which may allocate for slices longer than 23 bytes. Helpers that already return `view str`, such as `trim_view`, `split_views`, `lines_views`, and `words_views`, do not need an annotation on the result:

```blood
let line = "  hello  "
let trimmed: view str = line.trim_view()
let parts: Vec<view str> = line.split_views(" ")
```

## Owning what a view shows

A view is not an owner, so it cannot outlive its source or be stored in an owning container. The clone ladder has distinct steps for each shape:

| You have | You want | Call |
|---|---|---|
| `view T` | still a view of the same storage | `.clone()` copies the borrow, not the value |
| `view T` | an owned `T` | `.to_owned()` copies the viewed value |
| `[T]` | an owned `Vec<T>` | `.to_vec()` copies the elements |
| `Option<view T>` | an owned `Option<T>` | `.cloned()` or `get_cloned(i)` |
| a `str` slice you intend to own | an owned `str` | `s[a..b].clone()` or `.to_owned()` on a `view str` |

```blood title="src/owning.blood"
namespace app

pub struct Draft { body: str, tags: Vec<str> }

test "clone keeps a view; to_owned and to_vec own" {
    let words: Vec<str> = ["alpha", "beta", "gamma"]
    let w: view str = words[0]
    let still_view: view str = w.clone()
    let owned: str = still_view.to_owned()
    assert owned == "alpha"

    let nums: Vec<u64> = [3, 1, 2]
    let slice: [u64] = nums.view_of()
    let copied: Vec<u64> = slice.to_vec()
    assert copied == [3u64, 1, 2]
    let middle: Vec<u64> = nums.view_of()[1..3].to_vec()
    assert middle == [1u64, 2]

    let drafts: Vec<Draft> = [Draft { body: "one", tags: [] }]
    let owned_draft: Option<Draft> = drafts.get_view(0).cloned()
    assert owned_draft.is_some()
}
```

The important distinction is which call copies data. On an owner such as `str` or `Vec<T>`, `.clone()` duplicates the storage. On a view or a slice, `.clone()` only copies the reference or slice header, so it is free but still inherits the loan. `.to_owned()` on a `view T` and `.to_vec()` on a `[T]` are the operations that allocate an independent owner.

`Vec<str>` holds owned text and `Vec<view str>` holds views; they are different types. `w.trim()` returns owned `str` and fits in `Vec<str>`, while `w.trim_view()` is `view str` and fits in `Vec<view str>`. The `std.text.split_views` family returns `Vec<view str>` and never copies a character.

## Mutating through views and slices

A read view cannot be written. Mutation goes through `mut` parameters, `mut [T]` slices, or a `mut` receiver on a container method. The container APIs return writable slices where that is useful:

- `v.view_of_mut()` and `v.slice_mut(from, to)` give a mutable `[T]` over a `Vec<T>` or `buf<T>`.
- `bytes.slice_mut(from, to)` gives `[u8]` over a `std.bytes.Bytes`; `bytes.view_range(from, to)` is the read-only slice.
- `for x in mut v` edits each element of an array, slice, or `Vec` in place. The loop source cannot be written inside the body (`aliased_loop_source`).
- `std.mem.replace(mut place, move value)`, `std.mem.take(mut place)`, `std.mem.swap(mut a, mut b)`, and `Vec.replace` / `Vec.take` move owned values in and out of slots without a clone.

```blood title="src/mutate.blood"
namespace app

test "write through a mutable slice" {
    let v: Vec<u64> = [1, 2, 3, 4]
    let head: [u64] = v.slice_mut(0, 2)
    head[0] = 9
    head[1] += 10
    assert v[0] == 9
    assert v[1] == 12
    assert v[3] == 4
}

test "edit every element in place" {
    let v: Vec<u64> = [1, 2, 3]
    for x in mut v { x *= 2 }
    assert v == [2u64, 4, 6]
}

test "write bytes through a mutable byte slice" {
    let b: std.bytes.Bytes = std.bytes.Bytes.new()
    b.push_str("abc")
    let raw: [u8] = b.slice_mut(0, 3)
    raw[1] = 'Z'
    assert b.to_str()? == "aZc"
}
```

Writing through a read slice is `cannot_mutate_immutable_borrow`: a function taking `xs: [u64]` cannot assign `xs[0] = 9`; it must declare `mut xs: [u64]`, and its caller writes `f(mut v)` or passes `mut v.slice_mut(0, n)`. A `mut` slice also locks its source: while `head` is live, `v.push(5)` is `live_view` if `head` is used afterwards, and resizing the vector while a slice of it is held is refused for the same reason.

For owned slots, prefer moving helpers over clone-then-write. `std.mem.replace(mut slot, move value)` swaps a new owner in and returns the old one, `std.mem.take(mut slot)` takes the value and leaves its default, and `Vec.replace` / `Vec.take` do the same by index. These keep linear and owning values intact without a clone.

## Returning views and calling library helpers

A function that returns `view T` or `[T]` lends its storage to the caller. The result's origins are the non-`move` parameters it reads, so callers must keep those arguments alive and unmodified until the result is dead. A view of a local cannot escape (`view_escapes`); a view of a parameter can:

```blood title="src/views_return.blood"
namespace app

pub fn pick_view(a: view str, b: view str, first: bool) -> view str from { a, b } {
    if first { a } else { b }
}

pub fn trimmed(s: str) -> view str { s.trim_view() }

pub fn first_line(src: [u8]) -> [u8] {
    let end = src.find_byte(0, src.len(), '\n')
    src[0..end]
}

test "returned views stay tied to their sources" {
    let left = "left".clone()
    let right = "right".clone()
    assert pick_view(left, right, true).to_owned() == "left"
    assert trimmed("  hi  ").to_owned() == "hi"
    let bytes: [u8] = "one\ntwo"
    assert std.bytes.eq(first_line(bytes), "one")
}
```

`from { a, b }` is optional here because the checker infers the same origins, but writing it documents the ceiling. The pattern works for containers too: `std.text.split_views(s, sep)` returns `Vec<view str>` carrying the source's origin, while `sep` is taken by `move` so a temporary separator cannot become a dangling lender. `lines_views` and `words_views` follow the same rule.

Once you have a view, leaf library methods accept it directly:

- `str`, arrays, `Vec<T>`, and `std.bytes.Bytes` auto-borrow to `[T]` or `[u8]` parameters, so `std.bytes.eq(a, b)` and `std.bytes.find_byte(d, 0, d.len(), '\n')` take views without `.view_of()`.
- `[u8]` has the `std.bytes` dot-calls, such as `d.find_byte(0, d.len(), '\n')`, `d.is_valid_utf8()`, and range indexing `d[a..b]`.
- `str` helpers such as `std.text.from_utf8_slice(d)` and `std.text.split_views` accept a `view str` wherever they expect a read `str` parameter; the borrow flows through the call without a clone.
- `std.slice` / `std.sort` helpers take `[T]` or `mut [T]` slices; for example `std.sort.sort_by_key(mut s, |x: T| -> u64 { ... })` sorts a slice in place.

To keep a view across a scope change, convert it at the boundary: `.to_owned()` for `view T`, `.to_vec()` for `[T]`, and `.clone()` when you own a `str` slice you intend to keep. Leaving the borrow as a borrow is the cheapest option while the source is still alive.

:::exercise Write one borrowed helper and one owning helper
Implement `first_word(s: str) -> view str` without allocating, using `trim_view` and `find`. Then implement `owned_words(s: str) -> Vec<str>` using `split_views` and `.to_owned()`. Explain why the second function must convert each part.

:::answer Show solution
```blood
namespace app

pub fn first_word(s: str) -> view str {
    let t = s.trim_view()
    let end = t.find(" ") ?? t.len()
    t[0..end]
}

pub fn owned_words(s: str) -> Vec<str> {
    let parts: Vec<view str> = s.split_views(" ")
    let out: Vec<str> = []
    for part in parts {
        out.push(part.to_owned())
    }
    out
}

test "words" {
    assert first_word("  hi there ").to_owned() == "hi"
    let words = owned_words("a b c")
    assert words.len() == 3
    assert words[0] == "a"
    assert words[2] == "c"
}
```

`first_word` borrows `s`: `trim_view` and the final slice are `view str`, and the returned view is tied to the caller's `s`, so no bytes are copied. `owned_words` returns a `Vec<str>`, which owns its elements; `split_views` yields `Vec<view str>`, so each part must be copied with `.to_owned()` before it goes into the owning vector. Without the conversion, the push is `type_mismatch` (and if you kept the views, they would point into the caller's `s`, which a returned `Vec<str>` cannot do).
:::
:::

## What comes next

You can now move between borrowing, exclusive mutation, ownership transfer, and owned copies without guesswork: the callee's signature sets the call-site keyword, views stay tied to their sources, and `.to_owned()` / `.to_vec()` cross the boundary when ownership is needed. [Clones and the clone ladder](clones-clone-ladder.html) turns these rules into a cost-aware habit, explaining exactly what `.clone()` copies and how to spot clones you do not need.
