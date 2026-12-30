A seeded test takes `(seed: u64)` (runs seeds `0..8` by default); add `mut random: std.Tape` to draw shrinkable inputs. On failure, `blood test` shrinks the draws to a minimal case and prints a `bt1_` replay token.

## Seeds and the Tape choice stream

```blood
test "evenness matches parity" (seed: u64, mut random: std.Tape) {
    let n = random.pick(1000u64)
    assert (n % 2u64 == 0u64) == ((n & 1u64) == 0u64)
}
```

| Call | Draws |
|---|---|
| `random.pick(n)` | `0..n` (`n >= 1`). |
| `random.uint_span(lo, hi)` | `u64` in `lo..=hi`. |
| `random.int_span(lo, hi)` | `i64` in `lo..=hi`. |
| `random.draw<T>()` | `T` via `std.Draw` (choice `0` is simplest). |
| `random.bool()` | `false` or `true`. |
| `random.bytes(max)` | `Vec<u8>` of length `0..=max`. |
| `random.ascii(max)` | Printable ASCII `str` of length `0..=max`. |
| `random.utf8(max)` | Valid UTF-8 `str` of up to `max` scalars. |
| `random.vec<T>(max, elem)` | `Vec<T>` of length `0..=max` using `elem`. |

- Always draw from `random` instead of computing values from `seed` directly so the shrinker can see and shrink them.

## Reading a shrinking failure

```blood
fn page_count(rows: u64) -> u64 { rows / 25u64 }  // bug: drops partial last page

test "all rows fit on the pages" (seed: u64, mut random: std.Tape) {
    let rows = random.pick(1000u64)
    assert page_count(rows) * 25u64 >= rows
}
// Seed 0 fails at 535, shrinks to 1: assertion_failed: 0 < 1
```

```bash title="Terminal"
blood test --replay TOKEN
blood test --seed 0 -k "all rows fit"
blood test --seeds 0:64 -k "all rows fit"
blood test --engine vm --fuzz 5000
blood test --engine vm --trace "all rows fit" --seed 0
```

- `--replay TOKEN` runs alone (do not combine with targets, `-k`, or tags). Taped replay and `--fuzz` require `--engine vm`.
- `--seeds 64` is shorthand for `--seeds 0:64`. Neither `--seed` nor `--seeds` combines with `--fuzz` or `--replay`.
- Keep test titles stable so saved `bt1_` tokens keep matching.

:::trap Shrinking only sees what the test asserts
Returning early on bad input hides bugs from the shrinker. Reject invalid generated inputs on the tape and assert the real invariant.
:::

## Writing properties that shrink well

```blood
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

Combine tapes with `MemFs` for IO round trips:

```blood
test "bytes survive a MemFs round trip" (seed: u64, mut random: std.Tape) {
    provide { std.sys.MemFs } {
        let bytes = random.bytes(16u64)
        std.sys.Fs.write("/note.bin", bytes)?
        assert std.sys.Fs.read("/note.bin")? == bytes
    }
}
```

- Put one main fact per `assert` and prefer `assert actual == expected` so failures display both operands.

## `verify.property`

Add `verify` as a test-only dependency with `blood pkg add verify --test` (adds `test_deps: [Dep { name: "verify", source: .Blood }]`).

```blood
test "zigzag round-trips through verify.property" {
    verify.property(seed: 494, trials: 200) { mut t =>
        let bits = t.draw<u64>()
        zigzag_decode(zigzag_encode(bits)) == bits
    }
}
```

- `verify.property` runs a `|mut std.Tape| -> bool` closure, shrinks the first `false`, and asserts.
- Replay its printed tokens via `replay:` / `regress:` options (not `blood test --replay`).
- Use `verify.check` for a `Proof<()>` without asserting, or `verify.compare` for differential checks. See [Model checking with verify](model-checking-verify.html).

:::exercise Fix the pagination property
Change `page_count` to ceiling division and test both bounds with `random.uint_span(1u64, 1000u64)`: pages cover all rows, and one fewer page does not.

:::answer Show the fixed function and property
```blood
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

Both assertions depend directly on `rows` from the tape, so any regression shrinks to the smallest failing row count.
:::
:::

## What comes next

Next: [Deterministic tests with services and MemFs](deterministic-tests-services.html), [Model checking with verify](model-checking-verify.html), and the [command-line capstone](capstone-cli.html).
