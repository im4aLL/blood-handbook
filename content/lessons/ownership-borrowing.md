Blood gives every value one owner. Reads borrow, writes take an exclusive borrow, and moving hands ownership to the new binding. The rule set is Rust's, but the spelling is shorter: `let` bindings are mutable by default, parameters borrow unless they say `mut` or `move`, and there are no lifetime annotations to write.

This lesson teaches the model you will use in every Blood program: owners, views, and holders; how parameters and call sites agree; what moves do; how the compiler tracks a view back to its source; and the fixes it asks for when two loans conflict. The sizes and sharing rules for the zero-RC buffers are summarized here and covered in depth in [Linear types, Box, and Shared](linear-types-box-shared.html).

## One owner, many readers

Blood's ownership model rests on three words:

- An **owner** is the binding responsible for freeing a value. It frees the value after its last use, which can be before the block ends. `.clone()` makes a second owner by duplicating the value.
- A **view** is a read-only borrow of a place. `let w = v[0]` makes `w` a view of `v[0]`, and `let n = g.name` borrows the field; asking for `.clone()` on a view of an owner copies the value. `view T` (such as `view str`) and a slice `[T]` are explicit view types, and cloning one of those copies only the borrow.
- A **holder** is anything that keeps a view: a local, a `view T` struct field, a `Vec<view T>`, or a returned value. A loan ends at the holder's last use.

A type's ownership is declared once, on its definition:

- `@derive(Copy)` types copy bitwise. Assigning one copies it, and both bindings stay usable.
- `linear` types must be consumed exactly once. They are covered in [Linear types, Box, and Shared](linear-types-box-shared.html).
- Every other type is **affine**: assigning or passing it by value moves it, and `.clone()` is how you get an independent owner.

`let` has no `mut` marker. A local is writable from the moment you bind it:

```blood
let total: u64 = 0
total += 5
```

`let mut` and `let assert mut` are rejected with `old_syntax`. On bindings there is no `mut` marker; `mut` appears on parameter declarations and call sites, and in loop headers such as `for x in mut v`.

The common buffer types are zero-RC and inline-friendly on 64-bit hosts: `buf<T>` and `Vec<T>` are 24 bytes `{ ptr, len, cap }`, `str` is 24 bytes and stores up to 23 bytes inline, and `Box<T>` is an 8-byte handle. There is no hidden reference counting or copy-on-write in these values. Sharing beyond a lexical scope uses `Shared<T>`, `Channel<T>`, and `Sink<T>`, which are atomic reference-counted and linear; see [Linear types, Box, and Shared](linear-types-box-shared.html).

## Parameters borrow by default

A function signature decides how each argument is passed, and the call site repeats the keyword:

| Parameter | Call site | Meaning |
|---|---|---|
| `x: T` | `f(x)` | Read borrow. The callee cannot write the value or move out of it. |
| `mut x: T` | `f(mut x)` | Exclusive borrow. The callee may change the value in place. |
| `move x: T` | `f(move x)` | Ownership transfer. The callee keeps the value. |

A dot call supplies the receiver's `mut` (and `move`) itself, so you write `v.push(item)` rather than `v.push(mut v, item)`. The receiver of a method whose first parameter is `mut v` or `move v` never needs a keyword at the call.

Writing through a read parameter is `cannot_mutate_immutable_borrow`, and moving out of a read parameter is `moved_read_param`:

```blood title="src/cart.blood"
namespace app

@derive(Copy)
pub struct Cart { total: u64 }

pub fn add(mut c: Cart, price: u64) { c.total += price }

test "mut is written in the signature and at the call" {
    let c = Cart { total: 10 }
    add(mut c, 5)
    assert c.total == 15
}
```

Writing through a read parameter is refused before the call site matters:

```blood
/// cannot_mutate_immutable_borrow: c is a read borrow.
pub fn add_read(c: Cart, price: u64) { c.total += price }
```

Change the parameter to `mut c: Cart`, and every caller updates to `add(mut c, 5)`. The checker never guesses which callers want a write borrow.

## Moving values and returning owned values

Moving a non-`Copy` value transfers it. The old binding is uninitialized until you assign it again, and reading it before then is `use_after_move`:

```blood title="src/moves.blood"
namespace app

pub fn keep(move s: str) -> u64 { s.len() }

pub fn once() -> u64 {
    let s = "ab".concat("c")
    let n = s.len()
    keep(move s) + n
}

test "a moved value is gone until reassigned" {
    assert once() == 3
}
```

Reading the binding after the move is refused:

```blood
/// use_after_move: s was moved into keep.
pub fn twice(move s: str) -> u64 { keep(move s) + s.len() }
```

You can move one field out of a `mut` place and refill it before the binding is used again. If any path exits with a field still empty, the checker reports `mut_place_empty`:

```blood
pub struct Pair { a: str, b: str }

pub fn keep_str(move s: str) -> str { s }

pub fn swap_out(mut p: Pair) -> str {
    let old = keep_str(move p.a)
    p.a = "new"
    old
}
```

After `move p` as a whole, the whole binding is gone; writing a single field is `use_after_move`, while assigning the whole struct again is allowed. Copy values simply copy, so `v[0]` on a `Vec<u64>` leaves the vector intact, but `v[0]` on a `Vec<str>` is a view. Moving out of an element is refused with `move_from_index`; copy it out (`v[i].clone()`) or use `std.mem.replace`, `std.Vec.take`, or `std.Vec.replace`.

To return an owner from a borrowed heap parameter, either take the parameter by `move` or call `.clone()`. Returning a borrowed slice as `str` is allowed, but the result still borrows the caller's source:

```blood
/// Takes ownership and returns it: no copy.
pub fn pass(move s: str) -> str { s }

/// Borrows both inputs and returns a new owner.
pub fn pick(a: str, b: str, first: bool) -> str {
    if first { a.clone() } else { b.clone() }
}

/// The returned text still borrows s in the caller.
pub fn head(s: str) -> str { s[0..1] }
```

The last function is why the type name alone does not tell you whether a result is free: the checker tracks where the returned value came from. Callers of `head` cannot reassign or move the argument while they still use the result. Write `s[0..1].clone()` to return an owned copy, or declare `-> view str` to lend the slice explicitly.

## Views and origins without lifetime syntax

Blood has no lifetime annotations. For each function the checker computes the **origins** of every view: which places a returned or stored view may point into. It then checks each caller against that summary. A signature can also state the ceiling itself with `from`:

```blood
/// The result may point into a or b.
pub fn pick_view(a: view str, b: view str, first: bool) -> view str from { a, b } {
    if first { a } else { b }
}
```

A plain `str` parameter is already a read borrow, so away from a signature you spell `view str` when you want to keep the borrow explicit, for example `let tail: view str = s[a..b]`. That annotation is what makes the slice a zero-allocation borrow instead of an owned text value. `view T` also names struct fields, and `Vec<view str>` holds views returned by `std.text.split_views`, `lines_views`, and `words_views`.

The everyday rules for a live view are short:

- A loan ends at the holder's last use. Using `w` before `v.push("x")` is fine; using it after is `live_view`.
- A live view locks the place it points into, not sibling fields. A view of `g.name` blocks writes to `g.name` but not to `g.score`.
- An element is a place. `rows[i].n = 5` writes the row. `let r = rows[i]` is a view of it; assigning `r.n` changes through the view, and writing `rows[i].n` while a holder still reads it is `live_view`.
- A returned view carries its source's origins. A view of a local cannot escape the function (`view_escapes`), and a view cannot outlive the block that owns its source. Arena slices also stay inside their `provide { std.mem.Arena }` block (`region_escape_return`).

```blood title="src/views.blood"
namespace app

pub struct Game { name: str, score: u64 }

pub fn early(mut v: Vec<str>) -> u64 {
    let w = v[0]
    let n = w.len()
    v.push("x")
    n
}

pub fn play(mut g: Game) -> u64 {
    let n = g.name
    g.score += 1
    n.len()
}

pub fn lengths(src: str) -> Vec<view str> {
    src.split_views(",")
}

test "views end at their last use" {
    let v: Vec<str> = ["a", "b"]
    assert early(mut v) == 1
    let g = Game { name: "ada", score: 0 }
    assert play(mut g) == 3
}

test "split_views borrows its source" {
    let parts = lengths("a,b,c")
    assert parts.len() == 3
    assert parts[0].to_owned() == "a"
}
```

Using the view after the write is refused:

```blood
/// live_view: w still reads v[0] after the push.
pub fn late(mut v: Vec<str>) -> u64 {
    let w = v[0]
    v.push("x")
    w.len()
}

/// live_view: writing g.name conflicts with the live view n.
pub fn rename_bad(mut g: Game) -> u64 {
    let n = g.name
    g.name = "x"
    n.len()
}
```

Both refusals are fixed by ending the loan first: move `n.len()` before `g.name = "x"`, or clone the value you need (`let n = g.name.clone()`). `early` is accepted because the compiler sees that `w` is dead before `push` takes `mut v`.

:::trap A view is not a small copy
`let n = g.name` does not copy the text; it borrows `g.name` until `n`'s last use. That is good for speed, but it means `g.name` stays locked while `n` is alive. When you only need the text briefly, use it before the write and let the loan end; when you need to keep it through the write, call `.clone()` once and be explicit about the allocation.
:::

A returned view is tied to its inputs in the caller too. A function that returns a view of a local cannot compile:

```blood
pub fn made() -> str {
    let s = "ab".concat("c")
    s[0..1]   // view_escapes
}
```

The fix is to return an owner (`s[0..1].clone()` or `s`), or to take the source by parameter and return `-> view str` so the caller keeps it alive.

## Shared reads, exclusive muts, and common fixes

Many read borrows can point at the same place at once. A `mut` borrow is exclusive: it conflicts with any live view that still reads the place being changed, and with any other borrow of the same place. Two refinements make this practical:

- A `mut` call conflicts only with the places the callee actually changes. If `advance(mut g)` changes only `g.score`, a view of `g.name` survives the call; if `rename(mut g)` changes `g.name`, the same view makes the call `live_view`.
- Arguments finish before a direct receiver takes `mut`. `v.push(v.len())` and `v.push(wipe(mut v))` both work because the argument runs first and the receiver's `mut` borrow starts after it. Passing the same place twice, once as `mut`, is `call_aliases` or `aliased_call_arguments`; compute one value into a local first.

```blood
pub fn advance(mut g: Game) { g.score += 1 }

/// The view n survives advance, which only changes g.score.
pub fn play_advance(mut g: Game) -> u64 {
    let n = g.name
    advance(mut g)
    n.len()
}
```

A second alias fault shows up in loops: writing the loop source while iterating it is `aliased_loop_source` (`for x in v { v.push(x) }`); iterate an index range or a copy instead. In a `for x in mut v` loop, passing `mut v` or otherwise writing the source inside the body is also `aliased_loop_source`; work on `x` instead.

Most ownership diagnostics point at a one-line fix. This table is the working set:

| Diagnostic | Fix |
|---|---|
| `cannot_mutate_immutable_borrow` | Add `mut` to the parameter and write `mut` at the call site. |
| `moved_read_param` | Take the parameter by `move`, or `.clone()` the value you return or store. |
| `use_after_move` | Finish with the binding before moving it, clone before the move, or assign it again before reuse. |
| `live_view` | Use the view before the write or move, clone what the view holds, or reorder so the write happens first. |
| `view_escapes` | Return an owner (`.to_owned()` on a view, `.to_vec()` on a slice, `.clone()` on a borrowed `str`), or return `-> view T`. |
| `move_from_index` | Copy the element (`.clone()`), or use `std.mem.replace`, `std.Vec.take`, or `std.Vec.replace`. |
| `mut_place_empty` | Refill the moved field on every path before the place is used or the scope exits. |
| `convention_mismatch` | Write the callee's `mut` or `move` at the call, or `.clone()` the argument; fresh values can omit `move`. |
| `region_escape_return` | Keep the arena slice inside `provide { std.mem.Arena }`, or return an owned value. |

A good habit is to borrow first: use a view parameter or `get_view` when the callee only reads, and clone only when the value must outlive the source or two independent owners are genuinely needed. The next lesson develops the call-site conventions and view APIs in full; the clone ladder in [Clones and the clone ladder](clones-clone-ladder.html) covers what to do when a clone is actually required.

:::exercise Fix three ownership errors
These functions each fail to compile. For each one, name the diagnostic and write a corrected version.

```blood
namespace app

pub struct Counter { n: u64, label: str }

pub fn bump(c: Counter) { c.n += 1 }

pub fn keep(move s: str) -> u64 { s.len() }

pub fn name_len(s: str) -> u64 {
    let n = s.len()
    keep(move s)
    n + s.len()
}

pub fn relabel(mut c: Counter) -> u64 {
    let old = c.label
    c.label = "new"
    old.len()
}
```

:::answer Show solution
`bump` writes through a read parameter: `cannot_mutate_immutable_borrow`. Take `mut c: Counter` and call `bump(mut c)`.

`name_len` moves `s` into `keep` and then reads `s.len()`: `use_after_move`. Either read the last use before the move, or move once and return:

```blood
pub fn name_len(s: str) -> u64 {
    let n = s.len()
    n + keep(move s)
}

pub fn name_len_once(move s: str) -> u64 { keep(move s) }
```

`relabel` writes `c.label` while `old` still views it: `live_view`. Take the length before the write, or clone the label first:

```blood
pub fn relabel(mut c: Counter) -> u64 {
    let n = c.label.len()
    c.label = "new"
    n
}
```
:::
:::

## What comes next

You now know the core rules: parameters borrow, `mut` is exclusive, moving transfers ownership, and a view's loan ends at its last use while the checker tracks its origins. [Mut, move, and views](mut-move-views.html) goes deeper into call-site conventions, view-returning functions, and mutating through slices, and [Clones and the clone ladder](clones-clone-ladder.html) shows how to own a view without over-cloning.
