A warm Blood store lets `blood check` and `blood test` reuse prior type-checks and skip unaffected tests.

## Body edit vs. interface edit

| You changed | What Blood does |
|---|---|
| Function body | Rechecks that definition; reuses caller checks; reruns reaching tests |
| Signature / interface | Rechecks direct callers and reruns affected tests |
| Test or code it reaches | Reruns affected tests |

- In Blood's own 3.6M-line compiler checkout, checking a one-line body edit took about 0.2 seconds (one measurement, not a guarantee).

:::tip Interface edits are just wider
Run a focused file check/test for body edits, and widen `blood test` after changing a shared signature.
:::

## Check the smallest surface first

```blood title="src/receipt.blood"
pub fn subtotal(qty: u64, price: u64) -> u64 { qty * price }
pub fn with_tax(sub: u64) -> u64 { sub + sub / 10u64 }
```

```bash title="Terminal"
blood check src/receipt.blood          # body edit: check one file
blood test src/receipt_tests.blood     # run sibling tests
blood show --callers demo.with_tax     # blast radius (--kind calls, --all)
blood test --list demo.with_tax        # list reaching tests without running
```

| You changed | Run |
|---|---|
| Body of one definition | `blood check FILE`, then `blood test FILE` |
| Whole area or new test file | `blood check FILE`, then area `*_tests.blood` |
| Type or ownership rule | `blood check` smallest repro, then area tests |
| Program | `blood build ENTRY -o OUT`, then run it |

## Reading incremental test runs

- Output starts with `ok` when clean and prints `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, `refused`, and `cached`.
- No matching tests exits `2`.
- A test file runs its own tests. A non-test file or symbol runs sibling `*_tests.blood` plus one-hop callers (`--all-reaching` or `BLOOD_TEST_ALL_REACHING=1` widens past 500 tests).

| Flag | Effect |
|---|---|
| `-k TEXT`, `--exact` | Filter by name (`--exact` pairs with `-k`) |
| `--list` | List matching tests without running |
| `--last` | Print last report |
| `--failed` | Rerun only last failures |
| `--slowest N` | List N slowest tests |
| `--tag A,B`, `--skip-tag A` | Include or exclude tags |

:::trap A cold run is not an incremental run
Fresh checkouts, new compiler versions, and changed build flags start cold. Check the report counts and targets before clearing anything.
:::

## Bind once and know the cache

```bash title="Terminal"
blood load --stage-only .              # stage without checking
blood load .                           # stage and check whole workspace
blood cache prune --dry-run            # inspect eligible entries
blood cache prune --max-gb 20          # trim to 20 GiB
```

| Platform | Default cache root |
|---|---|
| Linux / macOS | `$XDG_CACHE_HOME/blood` or `~/.cache/blood` |
| Windows | `%LOCALAPPDATA%\blood\cache` |

- Store lives outside the checkout under `v1/ws/<key>/f<format>/` (no `.blood/` folder; `rm -rf .blood` clears nothing).
- Override with `BLOOD_CACHE_DIR` (absolute, no `..`, outside checkout) or `--db DIR` / `BLOOD_DB`.
- Auto-prunes to 85% above 10 GiB (`BLOOD_CACHE_MAX_GB=N`, or `0`/`off`/`none`).
- `--read-only-store` refuses disk changes (needs an accepted head from `blood check`).
- CI: cache `BLOOD_CACHE_DIR` (`objs/`, `v1/pkgs/`) and pass `--frozen` (locked, offline, cached).

## Habits that keep builds fast

- Check the changed file or symbol while iterating; keep interfaces stable during long edits.
- Narrow tests with `-k`, `--exact`, `--list`, and `--failed`; spot slow cases with `--slowest N`.
- Keep toolchain and build flags consistent so stored results match.
- Prune the cache instead of deleting it.

:::note Compiler work
Stage with `blood load --stage-only .`, run `blood check PATH` / `blood lint PATH`, and use `--read-only-store` once a head is accepted. See the [Blood repo](https://github.com/anomalyco/blood) for `--trace`, `--replay`, and `--engine vm`.
:::

:::exercise Predict the recheck
Predict what Blood reuses/reruns and the first command to run for each change to `src/receipt.blood` and `src/receipt_tests.blood`:
1. Change the formula inside `with_tax` and update its test.
2. Add a `rate: u64` parameter to `with_tax` and update callers.
3. Add a new test to `src/receipt_tests.blood` only.
4. CI restores `BLOOD_CACHE_DIR` and runs `blood test`.

:::answer Show the answers
1. Body edit: `with_tax` rechecked, callers reused, reaching tests rerun. Run `blood check src/receipt.blood` then `blood test src/receipt_tests.blood`.
2. Interface edit: direct callers rechecked, affected tests rerun. Run `blood show --callers demo.with_tax`, `blood check src/receipt.blood`, then `blood test`.
3. No caller rechecks. Run `blood test src/receipt_tests.blood`; new test runs, unchanged tests may hit cache.
4. Starts warm and reuses checks/tests. Without `BLOOD_CACHE_DIR`, the run starts cold.
:::
:::

## Next

Continue with [Tasks and structured scopes](tasks-structured-scopes.html), [Tour the toolchain](tour-the-toolchain.html), or the [command-line capstone](capstone-cli.html).
