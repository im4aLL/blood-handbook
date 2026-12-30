Every value in Blood has one owner. Reads borrow, writes take an exclusive `mut` borrow, and `move` transfers ownership. There are no lifetime annotations to write.

## Core terms

| Term | Meaning |
| --- | --- |
| **Owner** | Binding responsible for freeing a value (freed after its last use). `.clone()` makes a second owner. |
| **View** | Read-only borrow (`let n = g.name`, `view str`, `[T]`). Ends at its last use. |
| **Holder** | Anything storing a view (a local, a `view T` field, `Vec<view T>`, or a return value). |
| **`@derive(Copy)`** | Bitwise copy on assign/call; both bindings remain usable. |
| **Affine** | Default for non-`Copy` types: assign/pass moves it. |
| **`linear`** | Must be consumed exactly once. See [Linear types, Box, and Shared](linear-types-box-shared.html). |

`let` is mutable by default (`let mut` is rejected as `old_syntax`). Repeat `mut` only on parameters, call sites, and `for x in mut v`.

## Parameter conventions

```blood
fn add(mut c: Cart, price: u64) { c.total += price }
fn keep(move s: str) -> u64 { s.len() }

add(mut cart, 5)          // repeat mut at call site
cart.add(5)               // dot receiver supplies mut automatically
let n = keep(move text)   // transfers ownership
```

| Parameter | Call site | Meaning |
| --- | --- | --- |
| `x: T` | `f(x)` | Read borrow (cannot mutate or move out) |
| `mut x: T` | `f(mut x)` | Exclusive borrow (mutates in place) |
| `move x: T` | `f(move x)` | Ownership transfer |

## Moving values

```blood
let s = "hello"
let n = s.len()
keep(move s)      // s is moved here
// s.len()        // error: use_after_move
```

- You can move one field out of a `mut` place if you refill it before reuse (otherwise `mut_place_empty`).
- Elements cannot be moved out by index (`move v[i]` is `move_from_index`); use `.clone()`, `std.mem.replace`, `std.Vec.take`, or `std.Vec.replace`.
- To return an owner from a borrowed `str` parameter, take `move s: str` or call `.clone()`. Returning `s[0..1]` as `str` still borrows the caller's `s`.

## Views and origins

Blood infers which parameters a returned view borrows from. You can also state it with `from`:

```blood
pub fn pick_view(a: view str, b: view str, first: bool) -> view str from { a, b } {
    if first { a } else { b }
}

let parts: Vec<view str> = "a,b,c".split_views(",")
```

- A view ends at its last use:

```blood
let name = user.name
let len = name.len()    // last use of name
user.name = "bob"       // ok: loan already ended
```

- A live view locks only its own field, not sibling fields (`user.score += 1` is ok while viewing `user.name`).
- A view of a local cannot be returned (`view_escapes`). Return `.to_owned()` / `.clone()`, or take the source as a parameter.
- Arena slices cannot escape `provide { std.mem.Arena }` (`region_escape_return`).

:::trap A view is not a copy
`let n = g.name` borrows `g.name` until `n`'s last use. Use `n` before writing `g.name`, or call `g.name.clone()` if you need it to survive the write.
:::

## Aliasing rules

- Multiple read borrows are allowed at once.
- A `mut` borrow conflicts only with live views of the fields it actually writes.
- Receiver `mut` starts after argument evaluation, so `v.push(v.len())` works. Passing the same place twice with `mut` is `call_aliases` / `aliased_call_arguments`.
- Mutating a collection while iterating it is `aliased_loop_source`.

## Common diagnostics

| Diagnostic | Fix |
| --- | --- |
| `cannot_mutate_immutable_borrow` | Add `mut` to the parameter and call site |
| `moved_read_param` | Take `move` or `.clone()` the value |
| `use_after_move` | Use before moving, `.clone()`, or reassign |
| `live_view` | Finish using the view before the write/move, or `.clone()` |
| `view_escapes` | Return an owner (`.to_owned()`, `.to_vec()`, `.clone()`) or `-> view T` |
| `move_from_index` | Use `.clone()`, `std.mem.replace`, `Vec.take`, or `Vec.replace` |
| `mut_place_empty` | Refill the moved field on every path |
| `convention_mismatch` | Match the callee's `mut` or `move` keyword |
| `region_escape_return` | Keep arena slices inside `provide { std.mem.Arena }` |

:::exercise Fix three ownership errors
Name the diagnostic and fix each function:

```blood
pub struct Counter { n: u64, label: str }

pub fn bump(c: Counter) { c.n += 1 }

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
1. `bump`: `cannot_mutate_immutable_borrow`. Take `mut c: Counter` and call `bump(mut c)`.
2. `name_len`: `use_after_move`. Use `s` before moving: `let n = s.len(); n + keep(move s)`.
3. `relabel`: `live_view`. Read `let n = c.label.len()` before `c.label = "new"`.
:::
:::

## What comes next

Continue with [Mut, move, and views](mut-move-views.html) for call-site conventions and view APIs, or [Clones and the clone ladder](clones-clone-ladder.html) for minimizing clones.
