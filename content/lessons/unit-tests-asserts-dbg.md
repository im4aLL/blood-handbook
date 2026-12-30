A `test` block is a root declaration that can wire services with `provide`, propagate errors with `?`, and stop at the first failed `assert`. Keep short tests inline or place larger suites in sibling `*_tests.blood` files.

## Test blocks and running them

```blood title="src/note_tests.blood"
namespace demo.note

test "read a note from memory" {
    provide { std.sys.MemFs } {
        std.sys.write_text("note.txt", "hi")?
        assert std.sys.Fs.read_text("note.txt")? == "hi"
    }
}
```

- `test` blocks infer their `fails` row. Sibling `*_tests.blood` / `*_spec.blood` / `tests.blood` get their own batch and are skipped by ordinary builds.
- Keep titles stable once a seeded test saves a `bt1_` replay token.

```bash title="Terminal"
blood test
blood test -k greets
blood test math_tests.blood
blood test demo.math.add
```

- Non-test targets run sibling `*_tests.blood` plus one-hop callers (`--all-reaching` widens; >500 tests requires `--all-reaching` or `BLOOD_TEST_ALL_REACHING=1`). No match exits 2.
- See [deterministic services](deterministic-tests-services.html) for test layers.

## Assertions, Asserts, and helpers

```blood
priv fn check_window(n: u64) needs { std.test.Asserts } {
    if n < 10 || n > 20 {
        std.test.fail_msg("expected 10 <= n <= 20, got $n")
    }
}

test "helpers report through the harness" {
    check_window(10)
    std.test.assert_eq("double 21", 21u64 * 2u64, 42u64)
    std.test.assert_eq_str("phrase", "hello blood", "hello blood")
}
```

- Failed `assert` stops the test immediately without unwinding (`defer`/`errdefer` do not run).
- `std.r#test.RecordAsserts` backs `std.test.Asserts` inside tests; production `assert` traps with `assertion_failed`.

| Helper | Purpose |
|---|---|
| `assert_eq(label, got, want)` | Compares `Eq` values, prints `label` on failure. |
| `assert_eq_str(label, got, want)` | Compares strings, prints `label`, `got`, `want`. |
| `assert_msg(ok, label)` | Fails with `label` when false. |
| `fail_msg(label)` | Fails the test with `label`. |
| `expect(got, content)` | Inline snapshot (`blood test --update` rewrites in place). |
| `skip(reason)` | Runtime skip (non-empty reason required). |

- In `prop` / multi-seed tests, use `std.Gen.reject` or `std.Tape.reject` to discard one input instead of `std.test.skip`.

:::trap Helper assert traps without Asserts
A helper with `assert` but no `needs { std.test.Asserts }` lowers to a production trap (`assertion_failed`), losing operand reporting. Add `needs { std.test.Asserts }` to test helpers.
:::

## Debugging with dbg

```blood
pub fn double(n: u64) -> u64 {
    let out = n * 2
    dbg(out)                               // prints file:line in --dev; returns out
    out
}

test "double keeps the value" {
    assert double(dbg(21u64)) == 42u64
}
```

- Needs no service or `.Stdio`, works on any `std.Show` type, does not clone.
- Output appears in `--dev` (use `--show-output` on passing tests). Release builds and `--emit ir` strip the print while evaluating `expr` and warn `dbg_in_release`. Wasm discards output.
- External dependencies cannot call unshadowed `dbg`/`std.dbg` (`dbg_in_external`); use `needs { std.Log }`.

:::tip Put dbg where you can delete it
`dbg` is temporary inspection, not logging. Use `std.sys.Stdio.eprintln` or `std.Log` for messages you keep.
:::

## Attributes and CLI flags

```blood
@tag("fast", "unit")
@timeout(ms: 500)
test "bounded check" {
    assert 2u64 + 2u64 == 4u64
}

@target(os: "linux", os: "macos")
test "unix only" { assert true }

@skip("waiting on a behavior change")
test "known gap" { assert false }
```

- `@timeout(ms: 500)` uses `:` (not `=`). `@target` accepts `macos`, `linux`, `windows`, `wasm`.

| Flag | Effect |
|---|---|
| `TARGET...` | Run named tests, files, or symbols (`--all-reaching` widens). |
| `-k TEXT`, `--list` | Substring title filter; `--list` prints selection only. |
| `--tag A,B`, `--skip-tag A` | Any comma-separated tag; repeat `--tag` for AND. |
| `--seed S`, `--seeds START:COUNT`, `--fuzz N\|Ns` | Seeded runs or VM fuzzing. |
| `--replay TOKEN` | Replay one `bt1_` token alone (cannot combine with filters). |
| `--engine vm\|native` | VM (fibers, tapes, fuzz, trace) or native (release, update, show-output). |
| `--dev`, `--release` | `-O0` (default) or `-O3`. |
| `--trace TEST\|TOKEN` | VM verdict, frames, and last 256 events (add `--seed S` if seeded). |
| `--show-output`, `--slowest N` | Show captured output; print `N` slowest tests. |
| `--last`, `--failed`, `--update` | Last report, rerun failures, update `expect` snapshots. |

```bash title="Terminal"
blood test --tag fast,unit
blood test --list -k double
blood test --slowest 5
blood test --failed
```

:::exercise A tagged test with helpers
Write a test file for `clamp_percent(n: u64) -> u64` (caps at 100) using `@tag("unit")`, `@timeout(ms: 500)`, `dbg`, and a `needs { std.test.Asserts }` helper.

:::answer Show the test file
```blood title="src/percent_tests.blood"
namespace demo

fn clamp_percent(n: u64) -> u64 {
    if n > 100 { 100 } else { n }
}

priv fn expect_percent(input: u64, want: u64) needs { std.test.Asserts } {
    std.test.assert_eq("clamp_percent($input)", dbg(clamp_percent(input)), want)
}

@tag("unit")
@timeout(ms: 500)
test "percent values stop at 100" {
    expect_percent(0, 0)
    expect_percent(42, 42)
    expect_percent(101, 100)
    expect_percent(9999, 100)
}
```

Run with `blood test --tag unit --show-output`.
:::
:::

## What comes next

Next: [Property-based tests and shrinking](property-tests-shrinking.html), [Deterministic tests with services and MemFs](deterministic-tests-services.html), and the [command-line capstone](capstone-cli.html).
