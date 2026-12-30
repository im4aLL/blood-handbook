Blood reports compiler diagnostics with a snake_case error code and span, separates typed `fails` errors from uncatchable runtime traps, and exposes quick CLI inspection tools.

## Reading compiler diagnostics

```bash title="Terminal"
blood check                    # check package
blood map --sig 'std.Vec.*'    # look up missing method signatures
blood show --docs std.sys.Fs   # inspect service docs
blood guide traps              # offline traps card
```

`blood --json check` emits sorted compact diagnostic strings (same for `load`, pre-lint `lint`, and `build`):

```json title="blood --json check"
{
  "ok": false,
  "diagnostics": ["error[unbound_name] ..."]
}
```

- `blood --json lint` uses its own schema: `schema_version: 1`, `count`, `errors`, `warnings`, `advice`, `findings`.
- Fix the first refusal when `callee_facts` or other lowering errors cascade.
- Common checker codes: `type_mismatch`, `unbound_name`, `service_wiring`, `unhandled_failure`, `undeclared_failure`, `effect_kind_mismatch`, `convention_mismatch`, `invalid_inout_argument`, `use_after_move`, `derive_attr`, `untyped_literal`, `loop_arity_mismatch`, `infinite_loop_without_type`, `moved_read_param`, `region_escape_return`, `totality_violation`.

## Failures vs traps

- A **failure** (`fails { E }`, `fail`, `?`) is typed data. Uncaught failures print `blood failure: <Type>` and exit `1`.
- A **trap** is an uncatchable hard stop that skips `defer`/`errdefer`. Built programs exit `101`; `blood test` reports `fail cases=1: blood trap: <code> in <fn> at <file>:<line>` and exits `1`.

| Trap code | Cause and fix |
|---|---|
| `integer_overflow` | Checked `+`, `-`, `*`, unary `-`. Use `@overflow(wrap)`, `checked_add`, or `wrapping_add`. |
| `division_by_zero` | Traps even under `@overflow(wrap)`. Guard the divisor. |
| `shift_out_of_bounds` | Checked shift >= bit width (`@overflow(wrap)` masks). |
| `bounds_check` | `v[i]` / `xs[i]` out of range. Use `get_view(i)` or `get(i)?`. |
| `utf8_boundary` | `s[a..b]` splits UTF-8 or bad UTF-8 from C. Use `.chars()`, `.is_char_boundary(i)`, or `Bytes.to_str()?`. |
| `requires_violation` / `ensures_violation` | Runtime contract failed (`ensures` skipped on `fail`). |
| `assertion_failed` | False `assert` (traps even without a test service). |
| `empty_read` / `use_after_free` / `double_free` / `change_under_view` | Ownership violations. |
| `step_budget_exceeded` / `heap_budget_exceeded` / `buffer_copy_budget_exceeded` | `@budget` limit hit. Put `@budget` on a private wrapper. |

- Integer conversions wrap (`(-4i64).to_u64() == std.u64.MAX - 3`); float-to-int saturates (NaN -> `0`).
- Use `std.SecureMap` for untrusted keys; use `loop` with `continue(...)` instead of relying on tail-call elimination.

:::trap Traps are not failures
`try { .. } catch { .. }` cannot catch a trap; execution stops before any `catch` or `defer` runs.
:::

## Common syntax and call mistakes

| Mistake | Fix |
|---|---|
| `let mut x = 0` | `let x: u64 = 0` (`let` is mutable by default) |
| `s.len` | `s.len()`, `v.len()`, `xs.len()` (exception: `std.sys.Stat.len` is a field) |
| `u64::MAX`, `Vec::new` | Dot paths: `std.u64.MAX`, `Vec.new<T>()`, `Option.Some(x)` |
| Bare `Some(x)` / `Ok(x)` | `.Some(x)` / `Option.Some(x)` in expressions (bare works in patterns) |
| `"a" + "b"` | `"$a$b"`, `"${user.name}"`, or `s.push(t)` |
| Multiple `@derive` / `@derive(Clone)` | Single `@derive(Copy, Eq, Show)` above decl (no traits; `.clone()` is automatic) |
| `fn f() needs { S } fails { E } -> U` | Return type first: `fn f() -> U needs { S } fails { E }` |
| `f(x)` for `mut`/`move` param | `f(mut x)` / `f(move x)` (dot calls supply receiver `mut`) |
| Named parameter labels | Labels fill one trailing struct arg: `list("ab", offset: 5)` |
| `\|x\| x + 1` or `x as u64` | `{ x => x + 1 }`, `A -> B`, `x.to_u64()` |
| `import` / `use` | No imports; use full paths outside `@prelude` |
| `/* */` or trailing `;` | `//` / `///` only; one statement per line (`blood rewrite --pass namespace-semicolon`) |

`region`, `recur`, and `test` are keywords; escape identifiers as `r#region`, `r#recur`, `r#test`.

## Clone and indexing traps

| Clones or allocates | Prefer |
|---|---|
| `Vec.append_cloned(mut v, more)` | `Vec.append_move` / `Vec.append_copy` |
| `Vec.slice(v, a, b)` | `v.view_of()[a..b]` or `v.slice_mut(a, b)` |
| `v.get(i)`, `v.find(p)`, `v.filter(k)` | `v.get_view(i)` / `v[i]`; `find_index(p)`; `v.retain(k)` |
| `Map.get`, `get_str`, `lookup*` | `get_view(k)`, `get_view_str(key)` |
| `Map.keys`, `values`, `entries` | `keys_view()`, `values_view()`, `for_each`, `into_entries()` |
| `OrderedMap.at_index`, `key_at`, `value_at` | `key_view_at(i)`, `value_view_at(i)` |
| `s.items()` on a set | `items_view()` or `for_each` |

- `b.to_str()?` already owns its `str` (skip `.clone()`). Annotate `let tail: view str = s[a..b]` to avoid owning a copy.
- `move v[i]` is forbidden; use `std.mem.replace(mut v[i], move x)`, `Vec.replace`, or `Vec.take`.
- `match move` on implicitly recursive enums deep-clones tails (O(N^2)); use `Box<T>` with `.take()` or a `Vec` arena.

## CLI refusals and pre-alpha gaps

- Outside a `package.blood` / `workspace.blood` tree, `check`/`test`/`build` exit `2` (`{"ok":false,"error":"no_project",...}` with `--json`).
- Store errors: `no_store`, `cache_inside_checkout`, `invalid_slot`, `invalid_lock_name`, `not_a_dir`, `unusable_cache`, `cache_io`, `symlinked_store`. Run `blood check` once before `--read-only-store`.
- Parse refusals exit `2`: `missing_command`, `unknown_command`, `retired_command`, `unknown_flag`, `missing_value`, `missing_operand`, `extra_operand`, `bad_operand`. Query refusals exit `1` with `route: "query-v2"`, `error: "workspace_refused"`.
- Blood 0.0.27 is pre-alpha: check the [security policy](https://github.com/anomalyco/blood/blob/main/.github/SECURITY.md#what-blood-does-and-doesnt-protect). Unaudited crypto/TLS: `std.crypto`, BLAKE3 in `std.hash`, `pkg/{bls,jwt,kzg,merkle,secp256k1,tls,tls/io,http/tls}`.
- Not yet implemented: imports, `dyn` traits, associated types, generic trait methods, arithmetic operator overloading, `as` casts, `String`/`Substring`, `Map.iter()`/`Vec.iter()`, positional rest patterns (`Pt(a, ..)`), `Vec.first()`/`last()`, guaranteed tail calls, failing second-class closures, `for x in m` on `Map`.

:::exercise Fix the refusals

Correct this snippet so it checks and passes:

```blood
namespace demo

fn greet(name: str) -> str { "hello " + name }
fn bump(mut n: u64) { n += 1 }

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

```blood
namespace demo

fn greet(name: str) -> str { "hello $name" }
fn bump(mut n: u64) { n += 1 }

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
:::
:::

## What comes next

Continue with [Unit tests, asserts, and dbg](unit-tests-asserts-dbg.html), [Error handling with ?, ??, catch, and try](error-handling.html), or the [command-line capstone](capstone-cli.html).
