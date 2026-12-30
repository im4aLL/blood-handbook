A seeded test turns one test declaration into many runs. When the signature takes `(seed: u64)`, `blood test` runs seeds 0 through 7 by default; add `mut random: std.Tape` and the test can draw values from each seed's deterministic choice stream. When an `assert` fails, the runner shrinks the recorded draws toward smaller inputs that still fail, prints the seed and a `bt1_` replay token, and lets you reproduce the exact case. This lesson covers seeds, tapes, shrinking, replay, fuzzing, and how to write properties that shrink well.

## Seeds and the Tape choice stream

A seeded test adds a parameter after the title:

```blood title="src/seeded_tests.blood"
namespace demo

fn is_even(n: u64) -> bool {
    n % 2u64 == 0u64
}

test "evenness matches parity" (seed: u64, mut random: std.Tape) {
    let n: u64 = random.pick(1000u64)
    assert is_even(n) == (n % 2u64 == 0u64)
}
```

The default run executes seeds `0` through `7`, one independent run per seed. A plain `(seed: u64)` parameter is useful for sweeping a deterministic generator or repeating a test across seed values even without a tape. With a `mut random: std.Tape` parameter, each seed gives you a fresh tape that records every choice made during the run.

| Call | What it draws |
|---|---|
| `random.pick(n)` | A value in `0..n`; `n` must be at least 1. |
| `random.uint_span(lo, hi)` | A `u64` in the inclusive range `lo..=hi`. |
| `random.int_span(lo, hi)` | An `i64` in the inclusive range. |
| `random.draw<T>()` | A `T` through `std.Draw`; choice 0 is the simplest value. |
| `random.bool()` | `false` or `true`. |
| `random.bytes(max)` | A `Vec<u8>` of length `0..=max`. |
| `random.ascii(max)` | A printable ASCII `str` of length `0..=max`. |
| `random.utf8(max)` | A valid UTF-8 `str` of up to `max` scalars. |
| `random.vec<T>(max, elem)` | A `Vec<T>` of length `0..=max`, drawing elements with `elem`. |

Draw values through the tape instead of computing them from `seed` by hand. The runner can only shrink choices it recorded on the tape; a value you derive yourself with arithmetic disappears from the shrinker's view. `std.Draw` derives are designed so that choice `0` maps to `false`, `0`, `""`, an empty collection, or the simplest variant, which makes shrinking move toward readable minimal cases.

`random.pick` and `random.draw` take the tape as `mut`; the parameter is declared `mut random: std.Tape`, so calls like `random.pick(1000u64)` supply that borrow at the call site automatically.

## Reading a shrinking failure

The README's pagination property is a small example that fails on purpose:

```blood title="src/pages.blood"
namespace demo

fn page_count(rows: u64) -> u64 {
    rows / 25u64
}

test "all rows fit on the pages" (seed: u64, mut random: std.Tape) {
    let rows = random.pick(1000u64)
    assert page_count(rows) * 25u64 >= rows
}
```

`page_count` rounds down, so a partially full last page is dropped. Run the suite with `blood test`. On seed 0 the runner finds a failing input of 535 rows and shrinks it until only one row remains. The README records the minimum as `1` row, and running the printed `--replay` command shows `assertion_failed: 0 < 1`. The negated comparison is the failed assertion at the smallest input: `page_count(1) * 25` is `0`, and `0 >= 1` is false.

The failure report gives you the test name, the seed, the shrunk input description, the assertion operands when available, and a `bt1_` replay token. The token is tied to the exact seeded test root, so keep the test title stable if you save it. Repeat the failure with the printed command, which carries the `bt1_` token after `--replay` and the same `--engine` the failure used:

```bash title="Terminal"
blood test --replay TOKEN
blood test --seed 0 -k "all rows fit"
blood test --seeds 0:64 -k "all rows fit"
```

Replace `TOKEN` with the quoted `bt1_` string from the failure report. `--replay` runs the runner token by itself: do not combine it with targets, `-k`, or tags. A taped `--replay` needs the VM engine (`--engine vm`), and the token must name an exact seeded root, fit within the token's draw limit, and read every recorded draw. If the replay passes after you fix the bug, the failure depended on something outside the tape, such as thread timing or a real service; fix that source of nondeterminism rather than adding a retry.

`--seed S` runs one seed. `--seeds START:COUNT` runs a sweep starting at `START` for `COUNT` seeds, so `--seeds 0:64` runs 64 seeds; `--seeds 64` is shorthand for `--seeds 0:64`. Neither `--seeds` nor `--seed` can be combined with `--fuzz` or `--replay`. To search harder before committing a seed, use `--fuzz N` for N VM candidates or `--fuzz 30s` for a timed search. Both `--fuzz` and taped `--replay` require `--engine vm`; `--trace TEST` with `--seed S` shows the verdict, frames, and last events for one VM case.

:::trap Shrinking only sees what the test asserts

A property that returns early on suspicious input, or that checks only a weaker condition than the bug, has nothing useful to shrink. Put the real invariant in an `assert` and let the generator draw all inputs. If you need to discard an invalid generated case, mark it rejected on the tape instead of silently returning a pass.

:::

## Writing properties that shrink well

A property states a fact that must hold for every generated input. Round-trip properties compare an encode/decode pair; invariant properties check that a relationship stays true after an operation. The `zigzag` pair from the guide is a compact round-trip property:

```blood title="src/zigzag_tests.blood"
namespace demo.zigzag

fn zigzag_encode(n: u64) -> u64 {
    if n >> 63 == 1 { (n << 1) ^ std.u64.MAX } else { n << 1 }
}

fn zigzag_decode(n: u64) -> u64 {
    if n & 1 == 1 { (n >> 1) ^ std.u64.MAX } else { n >> 1 }
}

test "zigzag round-trips" (seed: u64, mut random: std.Tape) {
    let bits = random.draw<u64>()
    assert zigzag_decode(zigzag_encode(bits)) == bits
}
```

For a file or collection round trip, draw the input through the tape and exercise the real code path. This version mirrors the tape test in `std` and uses `MemFs` so it never touches disk:

```blood title="src/tape_memfs_tests.blood"
namespace demo.tape_memfs

test "bytes survive a MemFs round trip" (seed: u64, mut random: std.Tape) {
    provide { std.sys.MemFs } {
        let bytes = random.bytes(16u64)
        std.sys.Fs.write("/note.bin", bytes)?
        assert std.sys.Fs.read("/note.bin")? == bytes
    }
}
```

Keep one main fact per `assert` so failures name the broken invariant clearly, and give assertions values with a readable `Show` or `Eq` representation. Prefer `assert actual == expected` over hiding the comparison behind a boolean helper; the runner can show both operands when `==` fails.

## Running properties and `verify.property`

The built-in seeded test path is enough for most properties. When you want an explicit boolean closure over a `std.Tape`, the `verify` package adds `verify.property`:

```bash title="Terminal"
blood pkg add verify --test
blood pkg add verify --test --dry-run
```

`--test` adds `verify` to `test_deps`, so it is available to tests but not to the program's own build. The manifest entry looks like `test_deps: [Dep { name: "verify", source: .Blood }]`.

```blood title="src/verify_prop_tests.blood"
namespace demo.verify_zigzag

fn zigzag_encode(n: u64) -> u64 {
    if n >> 63 == 1 { (n << 1) ^ std.u64.MAX } else { n << 1 }
}

fn zigzag_decode(n: u64) -> u64 {
    if n & 1 == 1 { (n >> 1) ^ std.u64.MAX } else { n >> 1 }
}

test "zigzag round-trips through verify.property" {
    verify.property(seed: 494, trials: 200) { mut t =>
        let bits = t.draw<u64>()
        zigzag_decode(zigzag_encode(bits)) == bits
    }
}
```

`verify.property` runs a `|mut std.Tape| -> bool` closure for `trials` attempts, shrinks the first false result, and asserts a good verdict. The `replay:` and `regress:` fields of its options replay saved `bt1_` tokens. Tokens emitted by `verify.property` are printed as `replay token: <quoted>` and are passed back through `replay:` or `regress:`, not through `blood test --replay`; the test runner replays only tests whose signature takes `(seed: u64)`, with an optional trailing `mut t: std.Tape`, matching the exact test root name. Use `verify.check` if you want the `Proof<()>` value without the asserting shell, or `verify.compare` for differential checks. The [model checking lesson](model-checking-verify.html) covers the rest of the `verify` library.

:::exercise Fix the pagination property

The `page_count` example above fails because division rounds down. Change it to ceiling division and write a seeded test that proves both bounds: every page covers its rows, and the last page is needed. Use `random.uint_span(1u64, 1000u64)` so the input is at least one row, and shrink a failure by introducing a deliberate bug if you want to see the report.

:::answer Show the fixed function and property

```blood title="src/pages_tests.blood"
namespace demo.pages_fixed

fn page_count(rows: u64) -> u64 {
    (rows + 24u64) / 25u64
}

test "ceil pages cover every row and no page is wasted" (seed: u64, mut random: std.Tape) {
    let rows = random.uint_span(1u64, 1000u64)
    let pages = page_count(rows)
    assert pages * 25u64 >= rows
    assert (pages - 1u64) * 25u64 < rows
}
```

For `rows` from 1 through 1000, the first assertion says the pages cover all rows, and the second says removing one page would leave some row uncovered, so the count is exactly the ceiling. Both values flow from the tape, so a failure shrinks toward the smallest failing row count. `--seed 0` and `--seeds 0:64` both pass; run with `--replay` only when a failure prints a token.

:::
:::

## What comes next

You can now write seeded tests, draw from `std.Tape`, read a shrunk failure, and replay it from a `bt1_` token. Continue with [Deterministic tests with services and MemFs](deterministic-tests-services.html) so generated tests never depend on a real clock, environment variable, or file, then [Model checking with verify](model-checking-verify.html) to check every reachable state of a small finite model. For a tested end-to-end program, try the [command-line capstone](capstone-cli.html).
