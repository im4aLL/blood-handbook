A warm Blood store lets `blood check` and `blood test` skip work that cannot have changed. When you edit only the body of a function, Blood reuses earlier type-check results for its callers and reruns the tests that reach the edited code. When you change a signature, Blood rechecks direct callers as well. This lesson shows what gets rechecked and rerun, how to read incremental test output, where the cache lives, and how to keep the fast path fast.

## How a body edit differs from an interface edit

Blood checks definitions and keeps the results in a workspace store. The next run compares the current files with the store and decides what to check again. The rule is about interfaces: callers depend on a definition's signature, not on the statements inside its body.

| You changed | What Blood does on the next run |
|---|---|
| The body of one definition | Reuses earlier type-check results for callers; checks the edited definition |
| A signature or another part of a definition's interface | Rechecks direct callers of that definition |
| A test, or code a test reaches | Reruns the affected tests |

The README states the result plainly: "`blood check` reuses earlier results, and `blood test` skips tests whose results can't have changed. In Blood's own 3.6 million lines, checking a one-line change to a compiler function took about 0.2 seconds." That figure is one measurement on Blood's own compiler checkout, not a guarantee for every project or machine. The useful part is the mechanism: unchanged work is not repeated.

A body edit is the common case. If you change how `with_tax` computes its result, nothing about its parameter or return type changed, so callers keep their earlier checks. Only the edited definition is checked again, and tests that reach it rerun.

An interface edit invalidates more. If you add a parameter to `with_tax`, every direct caller must be checked against the new signature. Blood does not recheck the whole world: it walks to direct callers, then uses the test graph to rerun the tests that reach them.

:::tip Interface edits are not forbidden, just wider

Blood is designed to make interface changes safe, not to discourage them. Knowing that a signature edit rechecks direct callers helps you predict cost: plan a wider `blood test` run after changing a shared function, and use a focused run while you are only editing a body.

:::

## Check the smallest surface first

Keep the function and its tests in sibling files. The function lives in `src/receipt.blood`, and tests live in `src/receipt_tests.blood`:

```blood title="src/receipt.blood"
namespace demo

pub fn subtotal(qty: u64, price: u64) -> u64 { qty * price }

pub fn with_tax(sub: u64) -> u64 { sub + sub / 10u64 }
```

```blood title="src/receipt_tests.blood"
namespace demo

test "subtotal multiplies quantity by price" {
    assert subtotal(3u64, 250u64) == 750u64
}

test "with_tax adds ten percent" {
    assert with_tax(100u64) == 110u64
}
```

For a body edit in `with_tax`, run the file check and the file test:

```bash title="Terminal"
blood check src/receipt.blood
blood test src/receipt_tests.blood
```

`blood check PATH` checks the path you name. `blood test FILE` builds and runs the tests in that file; running `blood test` with no target discovers tests across the package.

When you are about to change a signature, ask the store who uses the definition:

```bash title="Terminal"
blood show --callers demo.with_tax
blood test --list demo.with_tax
```

`blood show --callers` lists uses of the symbol; `--kind calls` narrows to calls, and `--all` widens the search. `blood test --list demo.with_tax` lists the tests that reach a definition instead of running them. In compiler work, the same query is `blood test --list std.bytes.next_line`, which lists the tests that reach that definition.

The compiler workflow table summarizes the loop:

| You changed | Run |
|---|---|
| The body of one definition | `check FILE`, then `test FILE` |
| A whole area, or you added a test file | `check FILE`, then the area's `*_tests.blood` files |
| A type or ownership rule | `check` on the smallest example, then that area's tests |
| A program | `build ENTRY -o OUT`, then run it |

## Reading incremental test runs

A test run opens with `ok` when it is clean and ends with counts for `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, and `refused`, plus `cached` when results came from the store. Unaffected tests can be answered from stored results rather than executed, so `executed` can be much smaller than `listed` or `picked`. If no test matches your filters, `blood test` exits with code `2`.

Targets widen the selection in a controlled way. A test file runs its own tests. A non-test file or symbol runs its sibling `*_tests.blood` files plus one-hop callers, and `--all-reaching` widens that to every test that reaches the target. A bare name that would select more than 500 tests, or widen by more than 500, requires `--all-reaching` or `BLOOD_TEST_ALL_REACHING=1`.

Use the report flags to stay in the loop instead of rerunning everything:

| Flag | Effect |
|---|---|
| `-k TEXT`, `--exact` | Filter tests by name; `--exact` requires the whole name and pairs with `-k` |
| `--list` | List matching tests without running them |
| `--last` | Print the last report |
| `--failed` | Rerun only the last failures |
| `--slowest N` | List the N slowest tests |
| `--tag A,B`, `--skip-tag A` | Select or exclude tagged tests |

`--failed` is the fast way to iterate after a red run: fix one failure, rerun only the failures, and keep the rest of the suite untouched. `--slowest N` shows which tests dominate the run when incremental selection is already working and the remaining cost is in a few slow cases.

:::trap A cold run is not an incremental run

The first run in a fresh checkout, after changing compiler versions, or after changing build options has nothing to reuse and does more work. Do not judge incremental behavior from a cold run, and do not clear the cache to "reset" a surprising result. Inspect the report counts and the targets you asked for first.

:::

## Bind once and know the cache

`blood load` binds a checkout to its store and checks the workspace. `blood load --stage-only .` stages files without checking, which is useful when you want to set up a checkout and then choose your own checks. `blood load .` checks the whole workspace up front. After that, commands pick up source edits automatically. `--read-only-store` turns that automatic synchronization off and refuses changed files; it needs an accepted head, so run `blood check` first if Blood reports `--read-only-store needs an accepted head`.

Since v0.0.23, the cache lives outside the checkout:

| Platform | Default cache root |
|---|---|
| Linux | `$XDG_CACHE_HOME/blood` or `~/.cache/blood` |
| macOS | `$XDG_CACHE_HOME/blood` or `~/.cache/blood` |
| Windows | `%LOCALAPPDATA%\blood\cache` |

`BLOOD_CACHE_DIR` overrides the cache root; it must be an absolute path without `..` and outside the checkout. `--db DIR` or `BLOOD_DB` points at another store. Inside the cache, `v1/ws/<key>/f<format>/` holds one checkout's store, including check results and compiled code. Your project gains no `.blood` directory, and old `.blood/store*` folders are unused: `rm -rf .blood` no longer clears anything. To clear a store, delete its `<key>/` folder or `v1/ws/`.

Blood prunes the cache automatically: once it is over 10 GiB it trims to 85 percent, oldest first. `BLOOD_CACHE_MAX_GB` sets the limit as a whole number; `0`, `off`, or `none` disables automatic pruning. For manual control:

```bash title="Terminal"
blood cache prune --dry-run
blood cache prune --max-gb 20
```

In CI, cache `BLOOD_CACHE_DIR` so `objs/` and `v1/pkgs/` survive between jobs; a fresh clone otherwise starts with an empty store. To keep a store across separate clones, set `BLOOD_DB` outside the checkout and restore it. The store is keyed by checkout and build format, so flags that select a different build format do not share stored work. `--frozen` is the reproducible CI mode: locked, offline, and caching enabled.

## Habits that keep builds fast

Keep the store warm and make small asks:

- Check the changed file or symbol, not the whole workspace, while iterating.
- Run the smallest test target that covers the edit; use `-k`, `--exact`, and `--list` to narrow it.
- Keep interfaces stable during long editing sessions. A body edit reuses caller checks; a signature edit rechecks direct callers and reruns more tests.
- Keep the toolchain and build flags stable between routine runs so stored results match the work you are doing.
- Use `--failed` to repair failures, `--slowest N` to find expensive tests, and `--last` to re-read a report without running anything.
- Prune the cache instead of deleting it. A warm store is the speedup.

:::note Store details for compiler work

Compiler and standard-library work adds a few rules: stage with `blood load --stage-only .`, run `blood check PATH` and `blood lint PATH` on what you changed, and prefer `--read-only-store` once a head is accepted. The [Blood repository](https://github.com/anomalyco/blood) documents the per-stage commands, cache directories, and debug flags such as `--trace`, `--replay`, and `--engine vm` for tests.

:::

:::exercise Predict the recheck

You have a package with `src/receipt.blood` and `src/receipt_tests.blood` from above. Predict what Blood reuses and what it reruns in each case, and write the command you would run first:

1. You change the calculation inside `with_tax` and update its test expectation.
2. You add a `rate: u64` parameter to `with_tax` and update the callers.
3. You add a new test to `src/receipt_tests.blood` without touching `receipt.blood`.
4. A CI job restores `BLOOD_CACHE_DIR` from the previous run and runs `blood test`.

:::answer Show the answers

1. Body edit: `with_tax` is checked again, callers keep their earlier type checks, and the tests that reach `with_tax` rerun. Start with `blood check src/receipt.blood` then `blood test src/receipt_tests.blood`.
2. Interface edit: direct callers of `with_tax` are rechecked, and affected tests rerun. Inspect the blast radius with `blood show --callers demo.with_tax`, then run `blood check src/receipt.blood` and `blood test`.
3. A new test needs no callers rechecked. Run `blood test src/receipt_tests.blood`; the new test executes and unchanged tests can be served from the store.
4. With a restored cache, the run starts warm and can reuse checks and unchanged test results. Without the cache variable, the restore is ignored and the run starts cold.

:::
:::

## What comes next

You now know how to keep a Blood workspace warm, decide which command covers a change, and read what the runner did. Continue with [Tasks and structured scopes](tasks-structured-scopes.html) to see how `std.tasks` runs work concurrently, or return to [Tour the toolchain](tour-the-toolchain.html) for the full command set. For a project that ties these habits together, see the [command-line capstone](capstone-cli.html).
