A test block in Blood is a root: it can declare local values, wire services with `provide`, use `?`, and stop at the first failed assertion. Tests are ordinary `.blood` declarations, so you can keep a small test beside the function it checks or move a larger suite into a sibling `*_tests.blood` file. This lesson covers test layout, assertion behavior, `dbg`, test attributes, and the `blood test` flags that choose what runs.

## Test blocks and where they live

A test is written with `test "sentence title" { ... }`. Inline tests work in any `.blood` file, including the file that defines the function under test. Larger suites usually live in a sibling file such as `math_tests.blood`, `math_spec.blood`, or `tests.blood` in the same package and namespace. Without a `batches` entry in `package.blood`, test files get their own batch and are skipped by ordinary builds. Inline tests still compile with the file that holds them.

Tests are roots, so they can wire services with `provide` and propagate failures with `?`. That makes file, clock, environment, and random tests self-contained without changing the production function. Test blocks infer their `fails` row, so a test that uses `?` reports the failure when it happens.

```blood title="src/note_tests.blood"
namespace demo.note

test "read a note from memory" {
    provide { std.sys.MemFs } {
        std.sys.write_text("note.txt", "hi")?
        assert std.sys.Fs.read_text("note.txt")? == "hi"
    }
}
```

The [deterministic services lesson](deterministic-tests-services.html) covers the service layers in detail.

```blood title="src/lib.blood"
namespace demo

pub fn greet(name: str) -> str {
    "hello $name"
}

test "greets by name" {
    assert greet("blood") == "hello blood"
}
```

Test titles are sentences that state the expected behavior, such as `test "a failed lookup returns NotFound"` or `test "empty input keeps the previous value"`. The title appears in reports, is matched by `-k`, and is used by `--trace` and replay tokens. Keep titles stable once a seeded test has saved a `bt1_` replay token, because the runner matches the token to the exact test root name.

Run an inline or sibling file directly, or let `blood test` discover tests in the package:

```bash title="Terminal"
blood test
blood test -k greets
blood test math_tests.blood
blood test demo.math.add
```

When the target is a non-test file or symbol, `blood test` runs its sibling `*_tests.blood` plus one-hop callers. `--all-reaching` widens that search to every test that reaches the target. A bare name that selects more than 500 tests, or widening by more than 500, requires `--all-reaching` or `BLOOD_TEST_ALL_REACHING=1`. No test matching the filters exits 2.

## Assertions, Asserts, and helpers

Inside a test block, `assert expr` uses the built-in test check. It records the check, reports the failing site, and can show both operands when `==` fails. A failed test assertion ends the test immediately: it does not unwind, run `defer` or `errdefer`, or continue to later statements. In the VM this is a trap with `AssertionFailed`; native code writes the diagnostic to standard error and exits the test process.

A helper function called from a test does not automatically use the test check. If you want its `assert` to report through the harness, declare `needs { std.test.Asserts }`, or provide the service lexically:

```blood title="src/range.blood"
namespace demo

pub fn within(n: u64, lo: u64, hi: u64) -> bool {
    n >= lo && n <= hi
}

priv fn check_window(n: u64) needs { std.test.Asserts } {
    if !within(n, 10, 20) {
        std.test.fail_msg("expected 10 <= n <= 20, got $n")
    }
}

test "window check accepts its bounds" {
    check_window(10)
    check_window(20)
}

test "assert helpers label the failure" {
    std.test.assert_eq("double 21", 21u64 * 2u64, 42u64)
    std.test.assert_eq_str("phrase", "hello blood", "hello blood")
    assert std.test.assert_msg_tag(true, "ignored") == ""
}
```

The built-in service is `std.test.Asserts`, whose `check(site: u64, ok: bool)` is called by a wired `assert`. The test runner provides `std.r#test.RecordAsserts`, which counts checks and records the failing site. A custom `Asserts` layer does not intercept a failed `assert` or a `std.test.expect` mismatch; the compiler keeps those on the built-in path. In ordinary production code, outside a test root and without the service in `needs`, `assert` lowers to a conditional trap (`assertion_failed`) and needs no service at all.

Useful helpers in `std.test`:

| Helper | Purpose |
|---|---|
| `assert_eq(label, got, want)` | Compares two `Eq` values and prints `label` on failure. |
| `assert_eq_str(label, got, want)` | Compares strings and prints `label`, `got`, and `want` on failure. |
| `assert_msg(ok, label)` | Fails with the full `label` when `ok` is false. |
| `fail_msg(label)` | Fails the calling test with `label`. |
| `expect(got, content)` | Compares against an inline snapshot; `blood test --update` can rewrite `content` in place. |
| `skip(reason)` | Skips the test at runtime; an empty or whitespace-only reason fails. |

`std.test.skip` is the runtime form of `@skip`. In a `prop` or multi-seed test it skips the whole test on the first trial that calls it; call `std.Gen.reject` or `std.Tape.reject` if you only want to discard one generated input.

## Debugging with dbg

`dbg(expr)` evaluates `expr`, prints a line to standard error on native targets, and returns the value unchanged. It does not clone, does not require a service or `.Stdio`, and works for any type that has `std.Show`; `@derive(std.Show)` adds that to your own structs and enums. On native targets with source coordinates the line is prefixed with `file:line`.

```blood title="src/double.blood"
namespace demo

pub fn double(n: u64) -> u64 {
    let out = n * 2
    dbg(out)
    out
}

test "double keeps the value" {
    let n = dbg(21u64)
    assert double(n) == 42u64
}
```

The output appears under `blood test --dev` (the default unoptimized test run) or `blood run --dev`. Release builds strip `dbg` while still evaluating and returning the expression: `blood build` without `--dev`, `blood run --release`, `blood test --release`, and `--emit ir` even with `--dev`. They also emit a `dbg_in_release` warning. The value is still computed in an optimized build; only the `Show` call and stderr write disappear. Wasm targets discard the output too. A dependency cannot call unshadowed `dbg` or `std.dbg` (`dbg_in_external`); dependencies should accept `needs { std.Log }` and log through `std.Log`.

In tests, output from passing tests is captured by default. Add `--show-output` to print it; this is useful when `dbg` is inside a passing test. `blood test --release` strips `dbg` altogether, so use the default `--dev` test run when debugging.

:::tip Put dbg where you can delete it

`dbg(expr)` is a debugging tool, not logging. It returns the value so it can wrap an expression in place, but remember that release builds remove the print. For messages a program should keep, use `std.sys.Stdio.eprintln` or a log sink instead.

:::

## Attributes, filters, and test runs

Test attributes sit above the `test` declaration and can be stacked. The allowed attributes on a test are `@tag`, `@skip`, `@timeout`, and `@target`:

```blood title="src/attrs_tests.blood"
namespace demo

@tag("fast", "unit")
test "tags group related checks" {
    assert 2u64 + 2u64 == 4u64
}

@timeout(ms: 500)
test "bounded work finishes quickly" {
    assert demo.double(21) == 42u64
}

@target(os: "linux", os: "macos")
test "runs only on selected hosts" {
    assert true
}

@skip("waiting on a behavior change")
test "known gap" {
    assert false
}
```

`@tag("slow")` or `@tag("fast", "unit")` attaches one or more tags. `@skip("why")` skips the test and records the reason; the reason is required. `@timeout(ms: 500)` bounds one test in milliseconds; use the `key: value` form, not `ms = 500`. `@target(os: "macos")` accepts `macos`, `linux`, `windows`, or `wasm`, and repeating `os:` in one attribute selects either host. Outside the test block, `std.test.skip("why")` gives you the same skip verdict at runtime.

`blood test` accepts a broad set of filters and modes:

| Flag | Effect |
|---|---|
| `TARGET...` | Run named tests, files, or symbols. A non-test target uses sibling `*_tests.blood` plus one-hop callers; `--all-reaching` widens. |
| `-k TEXT`, `--list` | Filter by test title substring; `--list` only prints the selection. |
| `--tag A,B`, `--skip-tag A` | Select tests tagged with any comma-separated tag, or exclude named tags. Repeating `--tag` requires all named tags. |
| `--seed S`, `--seeds START:COUNT`, `--fuzz N\|Ns` | Run one seed, sweep a range (or `--seeds N` for `0:N`), or search for a failure. `--fuzz` takes a VM candidate count or a duration ending in `s`. |
| `--replay TOKEN` | Replay one runner `bt1_` token by itself; it cannot be combined with targets, `-k`, or tags. |
| `--engine vm\|native` | Use the VM interpreter or native code. Fibers, extra-parameter tapes, taped replay, `--fuzz`, and `--trace` need `vm`; `--release`, `--guard`, `--update`, `--show-output`, and sanitizers are native-only. |
| `--dev`, `--release` | Test at `-O0` (default) or `-O3`. |
| `--trace TEST\|TOKEN` | Run one VM case and print its verdict, frames, and last 256 events. For a seeded test, add `--seed S`. |
| `--show-output`, `--slowest N` | Show captured output; list the `N` slowest freshly executed tests. |
| `--last`, `--failed` | Print the last saved report, or rerun the last failures. |
| `--update` | May edit source files to update `std.test.expect` snapshots; review the diff. |

`--tag smoke,fast` selects tests with either tag, while `--tag smoke --tag fast` selects tests with both; `--skip-tag slow` removes tests carrying that tag. If the selected engine cannot run a test, the report uses `test_engine_unavailable`; drop `--engine` or use `--engine vm` when the test needs fibers, tapes, tracing, or fuzzing.

```bash title="Terminal"
blood test --tag fast,unit
blood test --list -k double
blood test -k "assert helpers" --show-output
blood test --slowest 5
blood test --failed
blood test --last
```

:::trap A helper assert that traps instead of reporting

If a helper called from a test has an `assert` but no `needs { std.test.Asserts }` and no lexical provider, the assert lowers to a production trap. The test stops with `assertion_failed` and you lose the test harness report, including the operands. Add `needs { std.test.Asserts }` to helper functions whose assertions should report through the test.

:::

:::exercise A tagged test with helpers

Write a sibling test file for a `clamp_percent(n: u64) -> u64` function that caps values at 100. Include a tagged test that uses `dbg`, an `assert_eq` helper, and a timeout attribute. Then run it with a tag filter.

:::answer Show the test file

```blood title="src/percent_tests.blood"
namespace demo

fn clamp_percent(n: u64) -> u64 {
    if n > 100 { 100 } else { n }
}

priv fn expect_percent(input: u64, want: u64) needs { std.test.Asserts } {
    let got = dbg(clamp_percent(input))
    std.test.assert_eq("clamp_percent($input)", got, want)
}

@tag("unit")
@timeout(ms: 500)
test "percent values stop at 100" {
    expect_percent(0, 0)
    expect_percent(42, 42)
    expect_percent(101, 100)
    expect_percent(9999, 100)
}

@skip("demonstrates a skipped case")
test "negative percent is out of scope" {
    assert false
}
```

```bash title="Terminal"
blood test --tag unit --show-output
```

The helper declares `needs { std.test.Asserts }`, so its `assert_eq` failure reports through the test harness. `dbg` prints each clamped value during a `--dev` run and returns it to `assert_eq`. `@skip` keeps the skipped case out of the run with a visible reason.

:::
:::

## What comes next

You can now place tests, route helper assertions through `std.test.Asserts`, debug with `dbg`, and select tests by tags and names. Continue with [Property-based tests and shrinking](property-tests-shrinking.html) to generate inputs from a `std.Tape`, then [Deterministic tests with services and MemFs](deterministic-tests-services.html) to remove the real clock, environment, and file system from your suite. For a complete tested program, see the [command-line capstone](capstone-cli.html).
