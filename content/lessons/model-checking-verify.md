The `verify` package unifies property tests, simulation, and finite-state model checking around one `Model` interface and `Proof` verdict.

## Add verify and write property tests

```bash title="Terminal"
blood pkg add verify --test
blood pkg add verify --test --dry-run
```

`--test` adds `Dep { name: "verify", source: .Blood }` to `test_deps` in `package.blood`.

```blood
verify.property(seed: 494, trials: 200) { mut t =>
    let bits = t.draw<u64>()
    zigzag_decode(zigzag_encode(bits)) == bits
}
```

- `verify.TrialOptions` fields: `seed` (default `0`, derives deterministic non-zero seed), `trials` (`100`), `shrink_replays` (`256`), `replay` (strict single `bt1_` token), `regress` (saved tokens before fresh trials), and `name`.
- `verify.check` returns `Proof<()>` without asserting; `verify.compare` checks a fast implementation against an oracle.
- `std.Tape` draws with `draw<T>()`, `pick(n)`, `uint_span(lo, hi)`, `int_span(lo, hi)`, `bytes(max)`, `ascii(max)`, `utf8(max)`, `vec(max, elem)`, and `bool()`. Reject invalid draws early with `t.assume(cond)` or `t.reject()`. See [property tests and shrinking](property-tests-shrinking.html).
- Pass `verify.property` `replay token: ...` strings back through `replay:` or `regress:`, not `blood test --replay`.

## Models: init, actions, step, check

Implement `verify.Model<S, A>` over pure config `m`, state `S: Clone + Eq + Hash`, and action `A: Clone`:

| Method | Contract |
|---|---|
| `init(m, mut out: Vec<S>)` | Push every initial state (empty fails closed as `InitNone`) |
| `actions(m, s, mut out: Vec<A>)` | Push every legal action in `s` (required so missing transitions cannot pass vacuously) |
| `step(m, s, a) -> Option<S>` | Next state, or `.None` if illegal |
| `check(m, s, mut broken: Vec<verify.FailureId>)` | Push one `FailureId` per broken invariant (default no-op) |

- `out` and `broken` are reused caller buffers.
- `verify.Named<A>` gives stable action names for traces, campaigns, and conformance.
- Optional `verify.Symmetric<S>` (`canonical(m, s) -> S`) lets `spec.fold()` collapse interchangeable states and report `folded` counts in `ProofStats.Graph`.

## Prove the airlock with try_explore

```blood
@derive(Copy, Eq, Ord, Hash)
priv enum Door { Shut, Cleared, Open }

@derive(Copy, Eq, Ord, Hash)
priv struct State { priv inner: Door, priv outer: Door }

@derive(Copy, Eq, Ord, Hash)
priv enum Action { AskInner, AskOuter, OpenInner, OpenOuter }

@derive(Copy)
priv struct Airlock { priv interlock: bool }
```

Implement `verify.Named<Action>` (`action_name`) and `verify.Model<State, Action>`:

```blood
impl verify.Model<State, Action> for Airlock {
    fn init(_m: Self, mut out: Vec<State>) {
        out.push(State { inner: Door.Shut, outer: Door.Shut })
    }
    fn actions(m: Self, s: State, mut out: Vec<Action>) {
        if (s.inner is .Shut) && !(s.outer is .Open) { out.push(Action.AskInner) }
        if (s.outer is .Shut) && !(s.inner is .Open) { out.push(Action.AskOuter) }
        if (s.inner is .Cleared) && !(s.outer is .Open) { out.push(Action.OpenInner) }
        if (s.outer is .Cleared) && (!m.interlock || !(s.inner is .Open)) { out.push(Action.OpenOuter) }
    }
    fn step(m: Self, s: State, a: Action) -> Option<State> {
        match a {
            Action.AskInner => if (s.inner is .Shut) && !(s.outer is .Open) { .Some(State { inner: .Cleared, outer: s.outer }) } else { .None },
            Action.AskOuter => if (s.outer is .Shut) && !(s.inner is .Open) { .Some(State { inner: s.inner, outer: .Cleared }) } else { .None },
            Action.OpenInner => if (s.inner is .Cleared) && !(s.outer is .Open) { .Some(State { inner: .Open, outer: s.outer }) } else { .None },
            Action.OpenOuter => if (s.outer is .Cleared) && (!m.interlock || !(s.inner is .Open)) { .Some(State { inner: s.inner, outer: .Open }) } else { .None },
        }
    }
    fn check(_m: Self, s: State, mut broken: Vec<verify.FailureId>) {
        if (s.inner is .Open) && (s.outer is .Open) {
            broken.push(verify.FailureId.invariant("doors", verify.FailureKind.Custom("both-open")))
        }
    }
}
```

```blood
let model = verify.spec<Airlock, State, Action>(Airlock { interlock: true })
let report = model.try_explore(.{ name: "airlock" })
let assert .Proved { stats: .Graph { states, .. } } = report.verdict // states == 8

let bug = verify.spec<Airlock, State, Action>(Airlock { interlock: false })
    .try_explore(.{ name: "airlock_bug" }) // .Violated (AskInner, AskOuter, OpenInner, OpenOuter)
```

- `try_explore(ExploreOptions)` returns `Explored { space, verdict }`; `Spec.explore` asserts `Proved` and returns `Space`.
- `ExploreOptions`: `name` (`"explore"`), optional `max_states` / `max_depth`, and `deadlock` (`false`).
- `Space` exposes `states_len`, `get_cloned`, `generated_edges`, `is_exhausted`, and `trace`. Same spec also supports `Spec.liveness`, `Spec.conform`, `Spec.refine`, and `Spec.linearizable`.

| Verdict | Meaning |
|---|---|
| `Proved { stats }` | Exhaustive check (`ProofStats.Graph`: `states`, `edges`, `depth`, `folded`, `sccs`, `fair`; `Linear`: `calls`, `configs`, `keys`) |
| `Bounded { states, edges, depth, reason }` | Stopped at `MaxStates` or `MaxDepth`; never a proof |
| `Sampled { accepted, rejected, masked }` | Random trials passed; evidence, never a proof |
| `Violated { id, detail, witness, secondary }` | Counterexample (`Trace`, lasso, edge, or shrunk tape) plus other distinct failures |
| `Unknown { reason, detail }` | `NoTrials`, `AllRejected`, `EmptyProperties`, `IncompleteSpace`, `BudgetExceeded`, `DriftedReplay`, `FoldedLiveness`, `InvalidSpec`, `Internal` |

:::trap Bounded or sampled is not a proof
`Proof.assert_proved()` rejects `Bounded`, `Sampled`, `Violated`, and `Unknown`. `Proof.assert_ok()` accepts `Proved` or `Sampled`.
:::

## Simulation, reachability, and campaigns

```blood
let proof = verify.simulate(
    "counter",
    verify.CampaignOptions { seed: 7u64, trials: 64u64, shrink_replays: 64u64 },
    |mut t: std.Tape, mut rt: verify.ReachTracker| -> verify.Check {
        let steps: u64 = t.pick(8u64)
        let n: u64 = 0u64
        for _ in 0..steps { n += t.pick(4u64) }
        let _ok: bool = rt.always("in_range", n <= 24u64)
        rt.reachable("ran")
        verify.Check.Pass
    },
)
proof.assert_ok()
```

- `CampaignOptions`: `seed` (`1`), `trials` (`128`), `max_steps` (`64`), `shrink_replays` (`256`), `name`. Sets `std.tasks.fiber_seed` automatically per trial.
- `verify.Check`: `.Pass`, `.Fail { op, kind, detail }`, or `.Reject`. Use `simulate_with` to pass a predeclared `ReachTracker`.
- `ReachTracker` prevents vacuous passes: predeclare with `expect(.Always | .Sometimes | .Reachable, name)`, record with `always`, `always_or_unreachable`, `sometimes`, `reachable`, `unreachable`, `maximize`, `minimize`, and verify with `check_all()` / `assert_all()`.

```blood
let rt = verify.ReachTracker.new()
rt.expect(.Sometimes, "drain")
let _miss: bool = rt.sometimes("drain", false)
let misses = rt.check_all().len() // 1; !rt.failed()
```

- For models, `Spec.campaign(opts)` asserts `Proved`/`Sampled` (`try_campaign` returns `Proof`); `Spec.sweep` returns a `Harvest` with one report per distinct failure; `verify.campaign` accepts a custom `verify.Judge`.
- Replay tokens with `verify.replay_simulate(token, mut reach, body)` or `Spec.replay_trace`.

## Mutation gates

```blood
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
```

`BreakVerdict` is `.Caught { mutant, id, token, detail }`, `.WrongFailure { .. }`, or `.Survived { .. }`. Pin `op` / `kind` so a mutant cannot pass by tripping an unrelated bug. `verify.assert_all_break(checks)` requires at least one check and passes only if all are caught.

:::exercise Prove a wrapping counter stays in range

Model `n: u64` in `0..=3` with action `Inc`. When `bug: false`, `3` wraps to `0`; when `bug: true`, `3` advances to `4`. Check `n <= 3`, prove 4 reachable states for the sound model, and show the buggy model is `Violated`.

:::answer Show the counter model

```blood title="src/counter_tests.blood"
namespace demo.counter

@derive(Copy, Eq, Hash)
priv struct CounterState { priv n: u64 }

@derive(Copy, Eq, Hash)
priv enum CounterAct { Inc }

@derive(Copy)
priv struct Counter { priv bug: bool }

impl verify.Model<CounterState, CounterAct> for Counter {
    fn init(_m: Self, mut out: Vec<CounterState>) { out.push(CounterState { n: 0u64 }) }
    fn actions(_m: Self, _s: CounterState, mut out: Vec<CounterAct>) { out.push(CounterAct.Inc) }
    fn step(m: Self, s: CounterState, _a: CounterAct) -> Option<CounterState> {
        if s.n < 3u64 { .Some(CounterState { n: s.n + 1u64 }) }
        else if m.bug { .Some(CounterState { n: 4u64 }) }
        else { .Some(CounterState { n: 0u64 }) }
    }
    fn check(_m: Self, s: CounterState, mut broken: Vec<verify.FailureId>) {
        if s.n > 3u64 {
            broken.push(verify.FailureId.invariant("counter", verify.FailureKind.Custom("out-of-range")))
        }
    }
}

test "the wrapping counter stays in range" {
    let report = verify.spec<Counter, CounterState, CounterAct>(Counter { bug: false })
        .try_explore(.{ name: "counter" })
    let assert .Proved { stats: .Graph { states, .. } } = report.verdict
    assert states == 4u64
}

test "the missing wrap is violated" {
    let bug = verify.spec<Counter, CounterState, CounterAct>(Counter { bug: true })
        .try_explore(.{ name: "counter_bug" })
    assert bug.verdict is verify.Proof.Violated { .. }
}
```
:::
:::

## What comes next

Continue with [Incremental builds and test selection](incremental-builds-test-selection.html), [First-party packages and libraries](first-party-packages.html), or the [JSON API capstone](capstone-json-api.html).
