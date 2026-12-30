Blood tries to tell you exactly what went wrong, where, and what to write instead. The compiler reports structured diagnostics with a code, a span, and often the expression to use in place of the one it refused. At runtime, a trap and a failure are different things: a failure is typed data you can propagate or catch, while a trap stops execution immediately. This lesson shows how to read both, walks through the mistakes that trip people up most often, and ends with the pre-alpha gaps you should not fight.

## Reading compiler diagnostics

Run `blood check` while editing, and `blood check PATH` or `blood check SYMBOL` when you want a narrow result. Every checker error carries a snake_case code such as `type_mismatch`, `unbound_name`, `service_wiring`, or `unhandled_failure`. The printed message can include a hint, the expression to write instead, and labels that name the places that explain the refusal: the broken `where` rule, the unhandled failure, the parameter, or the call site. A syntax error stops at the first refusal; a checker refusal can report several errors at once.

`blood --json check` emits a JSON report for tools:

```json title="blood --json check"
{
  "ok": false,
  "diagnostics": [
    "error[unbound_name] ..."
  ]
}
```

The diagnostics list contains sorted compact strings; there are no separate `code`, `span`, or `fix` fields. `blood --json load .`, pre-lint `lint`, and `build` load or check diagnostics use the same shape. `blood --json lint` has its own shape with `schema_version: 1`, `count`, `errors`, `warnings`, `advice`, and `findings`.

When a diagnostic names a missing method, look up the owner before guessing:

```bash title="Terminal"
blood map --sig 'std.Vec.*'
blood show --docs std.sys.Fs
blood guide traps
```

If `callee_facts` or another lowering error appears, fix the first refusal. Later errors can be echoes of a callee that was already refused.

## Failures, traps, and exit behavior

A failure is part of a function signature: `fails { E }` names the error types, `fail` raises one, and `?` propagates it. Uncaught failures print `blood failure: <Type>` to standard error and exit with status 1. A `main` may declare `fails { .. }`, or catch its failures to print a better message.

A trap is a hard runtime stop. It is not catchable, it skips `defer` and `errdefer`, and the process exits. Native `blood test` reports a trap as `fail cases=1: blood trap: <code> in <fn> at <file>:<line>` and exits 1. Built programs exit 101 on traps and 1 on uncaught failures. A failed `assert` in a test ends that test immediately without unwinding, running cleanups, or continuing.

| Trap code | Trigger and fix |
|---|---|
| `integer_overflow` | Checked `+`, `-`, `*`, and unary `-`. `@overflow(wrap)` wraps these and masks shift counts; `checked_add` or `wrapping_add` work per operation. `/ 0`, signed `MIN / -1`, and `MIN % -1` still trap. |
| `division_by_zero` | Applies even under `@overflow(wrap)`. Guard the divisor. |
| `shift_out_of_bounds` | A checked shift by the bit width or more. `@overflow(wrap)` masks the count. |
| `bounds_check` | `v[i]` or `xs[i]` past the end. Use `get_view(i)` or `get(i)?` when absence is expected. |
| `utf8_boundary` | `s[a..b]` split a UTF-8 scalar, or bad UTF-8 arrived from C. Use `.chars()` or `.is_char_boundary(i)`; collect external bytes in `std.bytes.Bytes`, then `bytes.to_str()?`. |
| `requires_violation` / `ensures_violation` | A runtime contract failed. `requires` blames the caller and call site; `ensures` blames the callee and is skipped when the body exits through `fail`. |
| `assertion_failed` | An `assert` was false. Production assertions trap without a test service. |
| `empty_read`, `use_after_free`, `double_free`, `change_under_view` | Ownership traps: reading never-written storage, using released storage, releasing twice, or using a view after a conflicting write or move. |
| `step_budget_exceeded`, `heap_budget_exceeded`, `buffer_copy_budget_exceeded` | Runtime `@budget` limits. Put `@budget(max_heap_allocs: 0)` on a private test wrapper or outer loop, not on a hot leaf that crosses units. |

Integer conversions wrap: `(-4i64).to_u64()` is `std.u64.MAX - 3`. Clamp first with `std.num.max` or `std.num.clamp`. Float-to-int conversions saturate, and NaN becomes 0. Blood has no guaranteed tail-call elimination, so unbounded dispatch should use a stateful `loop` with `continue(...)`. Unseeded `Map`, `Set`, and `OrderedMap` use a predictable hash; use `std.SecureMap<K, V>` for untrusted keys.

## Everyday syntax and call mistakes

These refusals are common when moving from Rust or C-style languages:

| Mistake | What Blood says or expects |
|---|---|
| `let mut x = 0` | `let` is mutable by default; `let mut` is refused as old syntax. Write `let x: u64 = 0`. `mut` belongs on parameters and call sites. |
| `s.len` | Write `s.len()`, `v.len()`, `xs.len()`. The field form still parses on text, slices, and arrays, but is not canonical. `std.sys.Stat` is different: `st.len` is a `u64` field, read without parentheses. |
| `u64::MAX`, `Vec::new`, `Option::Some` | Blood uses dot paths, never `::`. Write `std.u64.MAX`, `Vec.new<T>()`, `Option.Some(x)`. |
| bare `Some(x)` or `Ok(x)` | Refused as `unbound_name` in expressions. Write `.Some(x)` when the expected type is known, otherwise `Option.Some(x)`; use `.None` or `Option.None`. Bare variants still work in `match`, `is`, and `let ... else` patterns. |
| `"a" + "b"` | There is no `+` on `str`. Use `"$a$b"` or `"${user.name}"`, or mutate with `s.push(t)`. |
| `@derive` in the wrong place | Place one `@derive(...)` directly above the declaration it decorates, with every trait in one list: `@derive(Copy, Eq, Show) pub struct Row { .. }`. A duplicate `@derive` is refused (`derive_attr`); traits cannot carry `@derive`, `@derive(Copy)` is only for structs and enums, and `@derive(Clone)` or `@derive(std.Clone)` is refused because `.clone()` is automatic for non-linear types. `@derive(abi.C)` also works on `extern service` and `@export` functions. |
| `fn f() needs { S } fails { E } -> U` | Return type first: `fn f(x: T) -> U needs { S } fails { E }`. `needs` names services or layers; naming a concrete layer or fn is `effect_kind_mismatch`. A `fail` type not in `fails` is `undeclared_failure`; an unhandled one is `unhandled_failure`. |
| calling `f(x)` when `f(mut x: T)` | Write `f(mut x)`. Write `f(move x)` for a `move` parameter; the argument is gone afterward (`use_after_move`). A dot call supplies the receiver's `mut` itself: `v.push(x)`. A mismatch is `convention_mismatch`; a `mut` argument that is not a place is `invalid_inout_argument`. |
| labels as named parameters | A label never names a parameter. Labels after the positional arguments fill one trailing struct parameter: `list("ab", offset: 5)` is `list("ab", .{ offset: 5 })`. |
| closure syntax | Prefer brace closures `{ x => body }` and arrow types `A -> B`. Parenthesize a trailing closure or call inside `if`, `while`, `for`, and `match` headers. A stored closure is `fn(T) -> R` and cannot capture, need services, or fail; pass capturing closures straight into calls. Zero-argument calls use `retry() { refresh() }` or `{ => refresh() }` in argument position. |
| `x as u64` | No `as`. Use conversion methods such as `x.to_u64()`, `x.to_u8()`, and `x.to_f32()`. |
| `import`, `use` | There are no imports. Only `@prelude` items resolve bare (`Vec`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`, `Shared`, `Mutex`, `Atomic`). Use full paths for `std`, `bind`, `cli`, `abi`, and `ws`. |
| trailing semicolons | `;` is not needed at statement ends and is not canonical. Use one statement per line. Old `namespace foo;` and other legacy forms still parse, but `blood rewrite --pass namespace-semicolon` and the style guide remove them. |

`/* */` block comments are refused; use `//` comments and `///` docs. `region`, `recur`, and `test` are keywords, so name an identifier `r#region`, `r#recur`, or `r#test`.

## Indexing, gets, and clone traps

Indexing `v[i]` borrows and traps `bounds_check` when out of range. `v.get_view(i)` returns `Option<view T>` and borrows; `v.get_cloned(i)` returns `Option<T>` and clones; `v.get(i)` returns `T fails { std.NotFound }` and clones on a hit. `std.buf.get<T>(b, i)` borrows and traps `bounds_check`; it does not clone or fail. Using `v.get(i)?` in a function that does not declare `fails { std.NotFound }` is `unhandled_failure`; even when the failure row is declared, the hit clones, so prefer `get_view(i)` for reads and `get_cloned(i)` when you want an owned `Option<T>`.

This table from the traps guide covers the shortest-name methods that allocate or clone:

| Clones or allocates | Prefer |
|---|---|
| `Vec.append_cloned(mut v, more)` | `Vec.append_move(mut v, move more)` or `Vec.append_copy(mut v, more)` |
| `Vec.slice(v, a, b)` | `v.view_of()[a..b]` or `v.slice_mut(a, b)` |
| `v.get(i)`, `v.find(p)`, `v.filter(k)` | `v.get_view(i)` or `v[i]`; `find_index(p)`; `v.retain(k)` |
| `Map.get`, `get_str`, `lookup*` | `get_view(k)`, `get_view_str(key)` |
| `Map.keys`, `values`, `entries` | `keys_view()`, `values_view()`, `for_each`, `into_entries()` |
| `m.at_index`, `key_at`, `value_at` on `OrderedMap` | `key_view_at(i)`, `value_view_at(i)` |
| `s.items()` on a set | `items_view()` or `for_each` |

Two related gotchas: `b.to_str()?` already returns an owned `str`, so do not add `.clone()`. And `let tail = s[a..b]` usually produces an owned `str`; keep the annotation `let tail: view str = s[a..b]` when you want a zero-allocation borrowed view.

`match move` on an implicitly recursive enum deep-clones tails, which turns repeated pops into O(N^2) work. Use explicit `Box<T>` with `.take()`, or a `Vec` index arena. `move v[i]` is forbidden; use `std.mem.replace(mut v[i], move x)` or `std.Vec.replace` and `std.Vec.take`. `for x in vec` borrows and `for x in move v` owns and drains. Use `Vec.replace` or `Vec.take` to move a single slot out.

:::trap Traps are not failures

`try { .. } catch { .. }` cannot catch a trap. If `v[i]` is out of bounds or `a + b` overflows, the process stops before any catch arm or `defer` runs. Use fallible lookups (`get_view`, `get(i)?`) and checked arithmetic where the input is not already proven.

:::

## CLI refusals and pre-alpha gaps

Outside a `package.blood` or `workspace.blood` tree, `check`, `test`, and `build` exit 2. With `--json`, that refusal is `{"ok":false,"error":"no_project","message":"..."}`. The same small shape reports `no_store` and workspace-store errors such as `cache_inside_checkout`, `invalid_slot`, `invalid_lock_name`, `not_a_dir`, `unusable_cache`, `cache_io`, and `symlinked_store` (pass `--db DIR` for the target path). `blood --read-only-store needs an accepted head; run blood check first` means run `blood check` once without `--read-only-store`, or check your `--db` and `$BLOOD_DB` selection. `blood --json load` without a directory reports `{"ok":false,"error":"missing_operand","message":"load requires DIR","verb":"load"}`.

CLI parse refusals exit 2 with no `diagnostics`, using `{"ok":false,"error":"<code>","message":"..."}` plus optional `"verb"` and `"flag"` fields. Codes include `missing_command`, `unknown_command`, `retired_command`, `unknown_flag`, `missing_value`, `missing_operand`, `extra_operand`, and `bad_operand`. Query-engine host refusals instead return exit 1 with `route: "query-v2"`, `ok: false`, `error: "workspace_refused"`, and `message`.

Other common checker refusals include `untyped_literal` (annotate the binding or write `5u64`), `loop_arity_mismatch` (`continue` must pass every state value in order), `infinite_loop_without_type` (give the loop a `break` or `return`), `moved_read_param` (take the parameter by `move` or clone it), `region_escape_return` (do not return an arena view out of its `provide { std.mem.Arena }` block), `totality_violation` (a contract helper must be pure and total for `build`, `run`, and `test`), and `service_wiring` (declare `needs` or provide the service at a root).

Blood 0.0.27 is early pre-alpha with no backward compatibility before 1.0. The ownership checker is still early and accepts some unsafe programs; the [security policy](https://github.com/anomalyco/blood/blob/main/.github/SECURITY.md#what-blood-does-and-doesnt-protect) lists what Blood does and does not protect. Cryptography and TLS are unaudited and not for production: `std.crypto`, BLAKE3 in `std.hash`, `pkg/bls`, `pkg/jwt`, `pkg/kzg`, `pkg/merkle`, `pkg/secp256k1`, `pkg/tls`, `pkg/tls/io`, and `pkg/http/tls`. TLS is TLS 1.3 only, does not check revocation, and `--dev` builds have no constant-time tests.

Blood does not have yet: imports, `dyn` trait objects, associated types, generic trait methods, arithmetic operator overloading, `as` casts, `String`/`Substring`, explicit `Map.iter()`/`Vec.iter()`, positional rest patterns such as `Pt(a, ..)` (write `Pt(a, _)`), `Vec.first()`/`Vec.last()`, or guaranteed tail calls. Second-class closures cannot name failures. `Box<T>` owns one value; there is no implicit sharing. Map iteration uses `m.for_each(...)` or views; `for x in m` is rejected for `Map`.

:::exercise Fix the refusals

The following snippet has several common mistakes. Correct it so it checks and its test passes:

```blood
namespace demo

fn greet(name: str) -> str {
    "hello " + name
}

fn bump(mut n: u64) {
    n += 1
}

test "greets" {
    let mut count = 0
    bump(count)
    let maybe: Option<u64> = Some(1)
    let tail = "hello blood"[6..]
    assert greet("blood") == "hello blood"
    assert maybe == .Some(1u64)
    assert tail.len == 5
    assert count == 1
}
```

:::answer Show the corrected code

Remove `let mut`, label the `mut` argument, qualify `Some`, use a template instead of `+`, and write `.len()`.

```blood
namespace demo

fn greet(name: str) -> str {
    "hello $name"
}

fn bump(mut n: u64) {
    n += 1
}

test "greets" {
    let count: u64 = 0
    bump(mut count)
    let maybe: Option<u64> = .Some(1)
    let tail: view str = "hello blood"[6..]
    assert greet("blood") == "hello blood"
    assert maybe == .Some(1u64)
    assert tail.len() == 5
    assert count == 1
}
```

The slice annotation `view str` is optional here because the literal is borrowed storage, but keeping it documents that `tail` does not own a new string.

:::
:::

## What comes next

You can now tell a diagnostic from a trap, fix the everyday syntax and ownership refusals, and recognize the pre-alpha limits before they cost you time. Continue with [Unit tests, asserts, and dbg](unit-tests-asserts-dbg.html) to put these checks under a test, or revisit [Error handling with ?, ??, catch, and try](error-handling.html) for the failure side of the boundary. For a full build that exercises these rules, see the [command-line capstone](capstone-cli.html).
