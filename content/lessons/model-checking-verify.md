Unit tests check examples you write by hand; property tests sample many inputs; model checking checks every reachable state of a small finite state machine. The `verify` package gives Blood one `Model` vocabulary and several drivers that return a single `Proof` value. This lesson adds `verify` as a test dependency, writes property tests with `verify.property`, states an airlock controller as a model, proves its safety invariant with `try_explore`, and covers simulation, reachability tracking, campaigns, and mutation gates.

## Add verify and write property tests

`verify` is a test dependency, not a runtime dependency. Add it with:

```bash title="Terminal"
blood pkg add verify --test
blood pkg add verify --test --dry-run
```

The `--test` flag writes the package into `test_deps` in `package.blood`:

```blood title="package.blood"
Package {
    name: "app"
    entry: "app.main"
    test_deps: [Dep { name: "verify", source: .Blood }]
}
```

The simplest `verify` driver is `verify.property`. It runs a `|mut std.Tape| -> bool` closure for `trials` attempts, shrinks the first false result, and asserts a good verdict:

```blood title="src/verify_zigzag_tests.blood"
namespace demo.verify_zigzag

fn zigzag_encode(n: u64) -> u64 {
    if n >> 63 == 1 { (n << 1) ^ std.u64.MAX } else { n << 1 }
}

fn zigzag_decode(n: u64) -> u64 {
    if n & 1 == 1 { (n >> 1) ^ std.u64.MAX } else { n >> 1 }
}

test "zigzag round-trips across generated values" {
    verify.property(seed: 494, trials: 200) { mut t =>
        let bits = t.draw<u64>()
        zigzag_decode(zigzag_encode(bits)) == bits
    }
}
```

`seed:` and `trials:` are labels for fields of `verify.TrialOptions`, whose defaults are `seed: 0`, `trials: 100`, `shrink_replays: 256`, empty `replay` and `regress`, and an empty `name`. A zero seed derives a deterministic non-zero seed from the suite name. `replay:` runs one saved `bt1_` token strictly and ignores `seed`, `trials`, and `regress`; `regress:` replays saved tokens strictly before fresh trials. `verify.check` is the pure driver that returns `Proof<()>` instead of asserting; `verify.compare` is the differential driver that compares a fast implementation against a full oracle.

On `std.Tape`, draw with `t.draw<T>()`, `t.pick(n)`, `t.uint_span(lo, hi)`, `t.int_span(lo, hi)`, `t.bytes(max)`, `t.ascii(max)`, `t.utf8(max)`, `t.vec(max, elem)`, and `t.bool()`. Mark invalid generated cases rejected with `t.assume(cond)` or `t.reject()` and return early before any assertion or trapping operation. The [property testing lesson](property-tests-shrinking.html) covers the tape and shrinking in more depth.

Tokens emitted by `verify.property` print as `replay token: <quoted>` and are passed back through `replay:` or `regress:`. They are not passed to `blood test --replay`, because the test runner only replays tests whose signature takes `(seed: u64)`, with an optional trailing `mut t: std.Tape`, and matches the exact test root name.

## Models: init, actions, step, check

A model is a pure state machine over a state type `S` and an action type `A`. Implement `verify.Model<S, A>` with four methods:

| Method | Contract |
|---|---|
| `init(m: Self, mut out: Vec<S>)` | Append every initial state. A model with no initial state fails closed as `InitNone`. |
| `actions(m: Self, s: S, mut out: Vec<A>)` | Append every action legal in state `s`. `actions` is required, so omitting transitions cannot pass vacuously. |
| `step(m: Self, s: S, a: A) -> Option<S>` | Return the next state, or `.None` when `a` is not legal there. |
| `check(m: Self, s: S, mut broken: Vec<verify.FailureId>)` | Append one `FailureId` for each safety invariant the state breaks. The default is a no-op. |

`m` carries configuration such as a mode or a size, never mutable state. `out` and `broken` are caller-owned buffers that the drivers clear and reuse, so a walk reuses storage instead of allocating per state. State types used by `Spec.try_explore` need `Clone + Eq + Hash`; action types need `Clone`. `verify.Named<A>` supplies a stable action name for failure ids, witnesses, and printed traces; campaigns and conformance require it.

Optional `verify.Symmetric<S>` gives a `canonical(m, s) -> S` representative. Call `spec.fold()` to exchange the exact spec for a folded one; folded spaces certify concrete safety under symmetry up to their bounds and report `folded` state counts in `ProofStats.Graph`. Leave symmetry out until interchangeable states actually make the model too large.

## Prove the airlock with try_explore

The site's airlock exhibit shows an airlock whose two doors must never both be open, with a `bug` and `fixed` tab. Here is a complete model with the same shape: two doors, each `Shut`, `Cleared`, or `Open`, and four actions. The `Airlock` configuration controls whether the interlock is present:

```blood title="src/airlock_tests.blood"
namespace demo.airlock

@derive(Copy, Eq, Ord, Hash)
priv enum Door { Shut, Cleared, Open }

@derive(Copy, Eq, Ord, Hash)
priv struct State {
    priv inner: Door,
    priv outer: Door,
}

@derive(Copy, Eq, Ord, Hash)
priv enum Action {
    AskInner,
    AskOuter,
    OpenInner,
    OpenOuter,
}

@derive(Copy)
priv struct Airlock {
    priv interlock: bool,
}

impl verify.Named<Action> for Airlock {
    fn action_name(_m: Self, a: Action) -> str {
        match a {
            Action.AskInner => "ask-inner",
            Action.AskOuter => "ask-outer",
            Action.OpenInner => "open-inner",
            Action.OpenOuter => "open-outer",
        }
    }
}

impl verify.Model<State, Action> for Airlock {
    fn init(_m: Self, mut out: Vec<State>) {
        out.push(State { inner: Door.Shut, outer: Door.Shut })
    }

    fn actions(m: Self, s: State, mut out: Vec<Action>) {
        if (s.inner is .Shut) && !(s.outer is .Open) {
            out.push(Action.AskInner)
        }
        if (s.outer is .Shut) && !(s.inner is .Open) {
            out.push(Action.AskOuter)
        }
        if (s.inner is .Cleared) && !(s.outer is .Open) {
            out.push(Action.OpenInner)
        }
        if (s.outer is .Cleared) && (!m.interlock || !(s.inner is .Open)) {
            out.push(Action.OpenOuter)
        }
    }

    fn step(m: Self, s: State, a: Action) -> Option<State> {
        match a {
            Action.AskInner => {
                if (s.inner is .Shut) && !(s.outer is .Open) {
                    Option.Some(State { inner: Door.Cleared, outer: s.outer })
                } else {
                    Option.None
                }
            },
            Action.AskOuter => {
                if (s.outer is .Shut) && !(s.inner is .Open) {
                    Option.Some(State { inner: s.inner, outer: Door.Cleared })
                } else {
                    Option.None
                }
            },
            Action.OpenInner => {
                if (s.inner is .Cleared) && !(s.outer is .Open) {
                    Option.Some(State { inner: Door.Open, outer: s.outer })
                } else {
                    Option.None
                }
            },
            Action.OpenOuter => {
                if (s.outer is .Cleared) && (!m.interlock || !(s.inner is .Open)) {
                    Option.Some(State { inner: s.inner, outer: Door.Open })
                } else {
                    Option.None
                }
            },
        }
    }

    fn check(_m: Self, s: State, mut broken: Vec<verify.FailureId>) {
        if (s.inner is .Open) && (s.outer is .Open) {
            broken.push(verify.FailureId.invariant("doors", verify.FailureKind.Custom("both-open")))
        }
    }
}

test "both doors must never be open together" {
    let lock = Airlock { interlock: true }
    let model = verify.spec<Airlock, State, Action>(lock)
    let report = model.try_explore(.{ name: "airlock" })
    assert report.verdict is verify.Proof.Proved { .. }
}
```

`verify.spec<Airlock, State, Action>(lock)` binds the model, state, and action types once. `try_explore` takes `ExploreOptions` and returns `Explored { space, verdict }`; `Spec.explore` is the asserting shell that calls `Proof.assert_proved()` and returns the `Space`. `ExploreOptions` has `name` (default `"explore"`), optional `max_states` and `max_depth`, and `deadlock` (default `false`; set it when a state with no legal actions is a bug). The same spec also supports `Spec.liveness`, `Spec.conform`, `Spec.refine`, and `Spec.linearizable`, which are documented in the package README.

With `interlock: true`, the walk finds the initial state and seven more reachable states, eight in total, and no state has both doors open. To assert the count instead of matching with `is`, bind the verdict directly:

```blood
let report = model.try_explore(.{ name: "airlock" })
let assert .Proved { stats: .Graph { states, .. } } = report.verdict
assert states == 8u64
```

With `interlock: false`, the outer door can be cleared and opened while the inner door stays open, so the fourth action in the trace reaches both open:

In the same `demo.airlock` test file, add a buggy run:

```blood title="src/airlock_tests.blood"
test "the missing interlock allows both doors open" {
    let bug = verify.spec<Airlock, State, Action>(Airlock { interlock: false })
        .try_explore(.{ name: "airlock_bug" })
    assert bug.verdict is verify.Proof.Violated { .. }
}
```

The shortest counterexample is `AskInner`, `AskOuter`, `OpenInner`, `OpenOuter`; `Proof.Violated` carries the `FailureId`, a detail string, and a `Witness.Trace { steps, root }`. The verdict vocabulary is shared by every driver:

| Verdict | Meaning |
|---|---|
| `Proved { stats }` | Every reachable state and edge was checked. `ProofStats.Graph` carries `states`, `edges`, `depth`, `folded`, `sccs`, and `fair`; `ProofStats.Linear` carries `calls`, `configs`, and `keys`. |
| `Bounded { states, edges, depth, reason }` | The walk stopped at `MaxStates` or `MaxDepth`. This is a bound, never a proof. |
| `Sampled { accepted, rejected, masked }` | Random trials passed. This is evidence, never a proof. |
| `Violated { id, detail, witness, secondary }` | A counterexample was found: a trace, lasso, edge, or shrunk tape. `secondary` lists other distinct failures met on the way. |
| `Unknown { reason, detail }` | Nothing was decided: `NoTrials`, `AllRejected`, `EmptyProperties`, `IncompleteSpace`, `BudgetExceeded`, `DriftedReplay`, `FoldedLiveness`, `InvalidSpec`, or `Internal`. |

`Space` exposes `states_len`, `get_cloned`, `generated_edges`, `is_exhausted`, and `trace` when you want to inspect the graph yourself. A `Bounded` walk can still be useful for checking a large model up to a cap, but it must be handled with `try_explore`; `explore` ignores the space and fails the test because `Bounded` is not `Proved`.

:::trap A bounded or sampled result is not a proof

`Proof.assert_proved()` rejects `Bounded`, `Sampled`, `Violated`, and `Unknown`. `Proof.assert_ok()` accepts `Proved` or `Sampled`, so `verify.property` and randomized campaigns can pass on evidence, while an exhaustive model driver such as `Spec.explore` requires `Proved`. If you write a driver that inspects the verdict, use `try_explore` and decide what each variant means.

:::

## Simulation, reachability, and campaigns

`verify.simulate` runs trials without a model. Its body gets a fresh `mut std.Tape` per trial and a per-trial `mut verify.ReachTracker`, and returns a `verify.Check`:

```blood title="src/simulate_tests.blood"
namespace demo.simulate

test "simulated counter stays bounded" {
    let proof = verify.simulate(
        "counter",
        verify.CampaignOptions { seed: 7u64, trials: 64u64, shrink_replays: 64u64 },
        |mut t: std.Tape, mut rt: verify.ReachTracker| -> verify.Check {
            let steps: u64 = t.pick(8u64)
            let n: u64 = 0u64
            for _ in 0..steps {
                n += t.pick(4u64)
            }
            let _ok: bool = rt.always("in_range", n <= 24u64)
            rt.reachable("ran")
            verify.Check.Pass
        },
    )
    proof.assert_ok()
}
```

`CampaignOptions` has `seed` (default 1), `trials` (128), `max_steps` (64), `shrink_replays` (256), and `name`. Each trial is seeded deterministically from the campaign seed and attempt number, and the runner calls `std.tasks.fiber_seed` before the body so VM fiber schedules replay from the same seed. A `verify.Check` is `.Pass`, `.Fail { op, kind, detail }`, or `.Reject`; a rejected trial is counted but not treated as a pass. `verify.simulate` and `verify.simulate_with` have no asserting shell: they return `Proof<StepFrame>` and leave `proof.assert_ok()` to you. `verify.simulate_with` takes an explicit `mut ReachTracker` and is the form to use when the outer tracker has predeclared contracts.

`ReachTracker` records observations and catches vacuous passes. Predeclare a site with `rt.expect(.Always, name)`, `rt.expect(.Sometimes, name)`, or `rt.expect(.Reachable, name)`. Record with `always`, `always_or_unreachable`, `sometimes`, `reachable`, `unreachable`, `maximize`, and `minimize`. `rt.check_all()` returns every violated site; `rt.assert_all()` fails the test if any contract failed. An `always` site that was never evaluated, a `sometimes` site that was never true, and a `reachable` site never reached all fail at the end of the run.

```blood title="src/reach_tests.blood"
namespace demo.reach

test "reachability contracts catch a vacuous pass" {
    let rt = verify.ReachTracker.new()
    rt.expect(.Sometimes, "drain")
    let _miss: bool = rt.sometimes("drain", false)
    assert rt.check_all().len() == 1u64
    assert !rt.failed()
}
```

A pure `verify.simulate` run merges the per-trial trackers into its outer tracker; `verify.simulate_with` merges into the tracker you pass in. Both shrink a failing trial's tape into a `Witness.Tape` with a `bt1_` token. Replay a simulation token with `verify.replay_simulate(token, mut reach, body)` or the `replay:` field where a driver accepts it.

For a model, `Spec.campaign` runs randomized tape-backed action sequences against the exact spec. It needs `verify.Named<A>` and asserts `Proof.assert_ok()` on the result; `Spec.try_campaign` returns the `Proof` instead. `Spec.sweep` returns a `Harvest` with one report per distinct failure when you want every bug a batch of trials finds rather than stopping at the first:

Add this test to the same file:

```blood title="src/airlock_tests.blood"
test "random action sequences keep the interlock" {
    let sp = verify.spec<Airlock, State, Action>(Airlock { interlock: true })
    sp.campaign(verify.CampaignOptions { seed: 7u64, trials: 64u64, shrink_replays: 64u64 })
}
```

`Spec.campaign` accepts `Proved` or `Sampled`; a `Violated` or `Unknown` result fails the test. `verify.campaign` is the lower-level free function for a custom `verify.Judge` implementation. The package README also documents liveness under fairness, conformance and snapshot-backed refinement against a `Sut`, linearizability checking of concurrent histories, and Mermaid statechart rendering.

## Mutation gates

A proof that never fails proves little. The mutation gate checks that a deliberately broken model is caught by your model or property: `verify.breaks(mutant, proof, options)` expects a `Proof.Violated` and returns a `BreakVerdict`. Any non-violated verdict, including `Proved`, `Bounded`, `Sampled`, or `Unknown`, is reported as `Survived`. Use `BreakOptions { op, kind }` or trailing labels to pin the exact failure id so a mutant cannot pass by tripping an unrelated bug.

Add this mutation check to the same file:

```blood title="src/airlock_tests.blood"
test "the missing interlock is caught by its failure id" {
    let mutant = verify.spec<Airlock, State, Action>(Airlock { interlock: false })
        .try_explore(.{ name: "airlock_bug" })
        .verdict
    let check = verify.breaks(
        "missing_interlock",
        mutant,
        op: .Some("doors"),
        kind: .Some(verify.FailureKind.Custom("both-open")),
    )
    check.assert_caught()
}
```

A `BreakVerdict` can be `.Caught { mutant, id, token, detail }`, `.WrongFailure { .. }`, or `.Survived { .. }`. `BreakVerdict.assert_caught()` requires `Caught`; `verify.assert_all_break(checks)` takes a `Vec<BreakVerdict>`, requires at least one check, and passes only when every mutant was caught. A `Caught` verdict can carry the `bt1_` token of a shortened tape witness, which you can feed back into a replay option, `verify.replay_simulate`, or `Spec.replay_trace`.

Mutation checks are how you test a model after changing an action or an invariant: keep one safe spec and one or more mutant specs, run them through the same `try_explore` or `verify.property`, and assert that each mutant produces `Violated` with the expected id. If a mutant survives, your invariant is too weak or your action set never reaches the broken transition.

:::exercise Prove a wrapping counter stays in range

Model a counter whose state is `n: u64` in `0..=3`. The action `Inc` advances up to 3 and wraps from 3 to 0 when the model is sound; when `Counter { bug: true }` is set, 3 advances to 4 instead. Check the invariant `n <= 3` and prove that the sound model has four reachable states. Then show that the buggy model is `Violated`.

:::answer Show the counter model

```blood title="src/counter_tests.blood"
namespace demo.counter

@derive(Copy, Eq, Hash)
priv struct CounterState {
    priv n: u64,
}

@derive(Copy, Eq, Hash)
priv enum CounterAct {
    Inc,
}

@derive(Copy)
priv struct Counter {
    priv bug: bool,
}

impl verify.Model<CounterState, CounterAct> for Counter {
    fn init(_m: Self, mut out: Vec<CounterState>) {
        out.push(CounterState { n: 0u64 })
    }

    fn actions(_m: Self, _s: CounterState, mut out: Vec<CounterAct>) {
        out.push(CounterAct.Inc)
    }

    fn step(m: Self, s: CounterState, _a: CounterAct) -> Option<CounterState> {
        if s.n < 3u64 {
            Option.Some(CounterState { n: s.n + 1u64 })
        } else if m.bug {
            Option.Some(CounterState { n: 4u64 })
        } else {
            Option.Some(CounterState { n: 0u64 })
        }
    }

    fn check(_m: Self, s: CounterState, mut broken: Vec<verify.FailureId>) {
        if s.n > 3u64 {
            broken.push(verify.FailureId.invariant("counter", verify.FailureKind.Custom("out-of-range")))
        }
    }
}

test "the wrapping counter stays in range" {
    let sound = verify.spec<Counter, CounterState, CounterAct>(Counter { bug: false })
    let report = sound.try_explore(.{ name: "counter" })
    let assert .Proved { stats: .Graph { states, .. } } = report.verdict
    assert states == 4u64
}

test "the missing wrap is violated" {
    let bug = verify.spec<Counter, CounterState, CounterAct>(Counter { bug: true })
        .try_explore(.{ name: "counter_bug" })
    assert bug.verdict is verify.Proof.Violated { .. }
}
```

The sound `step` visits `0`, `1`, `2`, and `3`, then returns to `0`; the four states are `Proved`. The buggy model moves from `3` to `4`, and `check` records `counter out-of-range`, so `try_explore` returns `Violated` with a trace ending in that step.

:::
:::

## What comes next

You can now add `verify` as a test dependency, write `verify.property` checks, model a state machine with `init`, `actions`, `step`, and `check`, read every `Proof` verdict, and guard changes with mutation checks. Continue with [Incremental builds and test selection](incremental-builds-test-selection.html) to keep a growing suite fast, or read [First-party packages and libraries](first-party-packages.html) for the rest of the batteries-included stack. For a service you can verify with models and conformance checks, see the [JSON API capstone](capstone-json-api.html).
