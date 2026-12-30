export const tracks = [
  {
    id: "testing-verification",
    title: "Testing & Verification",
    description:
      "Master Blood test blocks, assertions, dbg, seeded Tape property tests with shrinking, deterministic service layers like MemFs and Clock.Test, and exhaustive model checking with verify.",
    difficulty: "Intermediate",
    lessons: [
      { slug: "unit-tests-asserts-dbg", title: "Unit tests, assertions, and dbg" },
      { slug: "property-tests-shrinking", title: "Property-based tests and shrinking" },
      { slug: "deterministic-tests-services", title: "Deterministic tests with services and MemFs" },
      { slug: "model-checking-verify", title: "Model checking with verify" },
    ],
    questions: [
      {
        id: "tv-01",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "unit-tests-asserts-dbg",
          title: "Unit tests, assertions, and dbg",
          section: "Assertions, Asserts, and helpers",
        },
        learn: {
          title: "Routing helper assertions through std.test.Asserts",
          summary:
            "Inside a test block, assert uses the built-in test check and reports operands through the runner. A separate helper function does not inherit that automatically: without needs { std.test.Asserts }, its assert lowers to a production conditional trap.",
          bullets: [
            "Add needs { std.test.Asserts } to helper functions that call assert or std.test.fail_msg.",
            "A failed test assertion stops the test immediately and does not unwind or run defer.",
            "Outside a test root and without the service, assert traps with assertion_failed and loses the harness report.",
          ],
          snippet:
            "priv fn check_window(n: u64) needs { std.test.Asserts } {\n    if n < 10 || n > 20 {\n        std.test.fail_msg(\"expected 10 <= n <= 20, got $n\")\n    }\n}",
        },
        prompt:
          "What happens when a test calls this helper function with check_window(5) and the assertion fails?",
        code:
          "priv fn check_window(n: u64) {\n    assert n >= 10 && n <= 20\n}\n\ntest \"window check\" {\n    check_window(5)\n}",
        options: [
          "The test runner automatically injects std.test.Asserts into every helper and prints both operands.",
          "The assert lowers to a production trap (assertion_failed), stopping the test without the test harness operand report.",
          "The compiler rejects the file because assert is only allowed inside a test block.",
          "The helper returns a failed Result that the test ignores unless it uses ?.",
        ],
        answer: 1,
        explanation:
          "A helper called from a test does not automatically use the test check. Without needs { std.test.Asserts } (or a lexical provider), assert lowers to a conditional trap (assertion_failed), so you lose the harness report and operand details. Adding needs { std.test.Asserts } wires the check through the runner.",
        playground: null,
      },
      {
        id: "tv-02",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "unit-tests-asserts-dbg",
          title: "Unit tests, assertions, and dbg",
          section: "Debugging with dbg",
        },
        learn: {
          title: "How dbg behaves in dev vs release builds",
          summary:
            "dbg(expr) evaluates expr, prints a line to stderr on native --dev runs, and returns the value unchanged without cloning. In release builds it strips the print while still evaluating and returning the expression.",
          bullets: [
            "dbg requires no service or .Stdio, only std.Show on the expression's type.",
            "Release builds, blood test --release, and --emit ir strip the print and emit dbg_in_release.",
            "External dependencies cannot call unshadowed dbg or std.dbg (dbg_in_external); they should use std.Log.",
          ],
          snippet:
            "let n = dbg(21u64)\nassert n * 2u64 == 42u64",
        },
        prompt:
          "What happens when you run blood test --release on code containing let n = dbg(compute())?",
        code: null,
        options: [
          "It is a hard compile error because dbg is forbidden outside --dev.",
          "compute() is skipped completely and n gets a default value.",
          "dbg strips the Show call and stderr write, emits a dbg_in_release warning, and still evaluates and returns compute().",
          "It still prints to stderr, but omits the file:line prefix.",
        ],
        answer: 2,
        explanation:
          "Release builds (including blood test --release and --emit ir) remove the Show formatting and stderr write while preserving evaluation and return of the wrapped expression. They also emit a dbg_in_release warning. Only external dependencies are barred from calling unshadowed dbg (dbg_in_external).",
        playground: null,
      },
      {
        id: "tv-03",
        type: "code",
        difficulty: "easy",
        lesson: {
          slug: "unit-tests-asserts-dbg",
          title: "Unit tests, assertions, and dbg",
          section: "Attributes, filters, and test runs",
        },
        learn: {
          title: "Stacking test attributes with key: value syntax",
          summary:
            "Tests support four attributes: @tag, @skip, @timeout, and @target. Named arguments on test attributes use colon syntax (key: value), not equals syntax.",
          bullets: [
            "@timeout(ms: 500) bounds a single test in milliseconds.",
            "@skip(\"reason\") requires a reason string.",
            "@tag(\"fast\", \"unit\") attaches tags for --tag and --skip-tag selection.",
          ],
          snippet:
            "@tag(\"fast\", \"unit\")\n@timeout(ms: 500)\ntest \"bounded work finishes quickly\" {\n    assert 21u64 * 2u64 == 42u64\n}",
        },
        prompt: "Which attribute declaration is valid Blood syntax on a test block?",
        code: null,
        options: [
          "@timeout(ms: 500)",
          "@timeout(ms = 500)",
          "@skip()",
          "@target(os = \"linux\")",
        ],
        answer: 0,
        explanation:
          "Blood test attributes use key: value syntax, so @timeout(ms: 500) and @target(os: \"linux\") are valid. Using = is rejected, and @skip requires a reason string describing why the test is skipped.",
        playground: null,
      },
      {
        id: "tv-04",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "property-tests-shrinking",
          title: "Property-based tests and shrinking",
          section: "Seeds and the Tape choice stream",
        },
        learn: {
          title: "Drawing from std.Tape so shrinking can work",
          summary:
            "A seeded test with (seed: u64, mut random: std.Tape) runs seeds 0 through 7 by default, recording every draw on the tape. When an assert fails, the runner shrinks the recorded tape choices toward the smallest failing input.",
          bullets: [
            "Use random.pick, random.uint_span, random.int_span, random.draw<T>(), random.bytes, etc.",
            "std.Draw derives map choice 0 to the simplest value (false, 0, \"\", empty collection).",
            "Values derived manually from seed arithmetic are invisible to the shrinker.",
          ],
          snippet:
            "test \"evenness matches parity\" (seed: u64, mut random: std.Tape) {\n    let n: u64 = random.pick(1000u64)\n    assert (n % 2u64 == 0u64) == ((n & 1u64) == 0u64)\n}",
        },
        prompt:
          "Why should a seeded property test draw inputs via mut random: std.Tape instead of hashing seed with manual arithmetic?",
        code: null,
        options: [
          "seed: u64 is always 0 unless a std.Tape parameter is present.",
          "Manual arithmetic on seed triggers a compiler error inside test blocks.",
          "std.Tape automatically proves the property exhaustively for all u64 values.",
          "The runner can only shrink choices recorded on the tape; arithmetic derived from seed is invisible to the shrinker.",
        ],
        answer: 3,
        explanation:
          "Shrinking works by replaying and reducing the recorded stream of choices on std.Tape. If you compute inputs directly from seed, the shrinker has no recorded choices to simplify. seed: u64 does sweep 0..7 even without a tape, and property tests sample rather than exhaustively prove.",
        playground: null,
      },
      {
        id: "tv-05",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "property-tests-shrinking",
          title: "Property-based tests and shrinking",
          section: "Reading a shrinking failure",
        },
        learn: {
          title: "Interpreting a shrunk assertion failure",
          summary:
            "When a seeded property fails, the runner shrinks the tape draws until it finds a minimal counterexample and prints the negated comparison. For integer division bugs, shrinking typically reduces large inputs down to 1.",
          bullets: [
            "page_count(rows) = rows / 25u64 truncates downward, dropping a partial last page.",
            "On rows = 1, page_count(1) * 25 is 0, so assert 0 >= 1 fails and prints 0 < 1.",
            "Ceiling division is (rows + 24u64) / 25u64.",
          ],
          snippet:
            "fn page_count(rows: u64) -> u64 {\n    (rows + 24u64) / 25u64\n}",
        },
        prompt:
          "What minimal failing input and comparison does Blood's shrinker report for this seeded test?",
        code:
          "fn page_count(rows: u64) -> u64 {\n    rows / 25u64\n}\n\ntest \"all rows fit on the pages\" (seed: u64, mut random: std.Tape) {\n    let rows = random.pick(1000u64)\n    assert page_count(rows) * 25u64 >= rows\n}",
        options: [
          "rows = 0, reporting assertion_failed: 0 < 0",
          "rows = 1, reporting assertion_failed: 0 < 1",
          "rows = 24, reporting assertion_failed: 0 < 24",
          "rows = 26, reporting assertion_failed: 25 < 26",
        ],
        answer: 1,
        explanation:
          "For rows = 0, 0 * 25 >= 0 holds, so 0 passes. For rows = 1, 1 / 25 is 0, so 0 >= 1 is false and the shrinker stops at rows = 1 with assertion_failed: 0 < 1. 24 and 26 also fail, but the shrinker reduces them to the smallest counterexample, 1.",
        playground: null,
      },
      {
        id: "tv-06",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "property-tests-shrinking",
          title: "Property-based tests and shrinking",
          section: "Running properties and verify.property",
        },
        learn: {
          title: "Replaying bt1_ tokens from the runner vs verify.property",
          summary:
            "Both the built-in seeded test runner and verify.property print bt1_ replay tokens, but they are replayed through different mechanisms. The CLI flag --replay only accepts tokens belonging to a seeded test root signature.",
          bullets: [
            "blood test --replay TOKEN runs alone (no targets, -k, or tags) and needs --engine vm for taped replay.",
            "The runner matches a bt1_ token to the exact test root name with (seed: u64) and optional trailing mut t: std.Tape.",
            "Tokens emitted by verify.property are passed back via its replay: or regress: option, not blood test --replay.",
          ],
          snippet:
            "verify.property(seed: 494, trials: 200) { mut t =>\n    let bits = t.draw<u64>()\n    zigzag_decode(zigzag_encode(bits)) == bits\n}",
        },
        prompt:
          "A test using verify.property prints a failure with \"replay token: bt1_...\". How do you replay that exact counterexample?",
        code: null,
        options: [
          "Pass it to blood test --replay TOKEN -k \"my test\".",
          "Pass it to blood test --seed TOKEN --engine native.",
          "Pass it back through the replay: or regress: option of verify.property, not blood test --replay.",
          "Delete the test title so the runner ignores root matching.",
        ],
        answer: 2,
        explanation:
          "verify.property tokens are replayed via the replay: or regress: field of verify.property options. blood test --replay TOKEN only works for tests whose signature takes (seed: u64) with an optional trailing mut t: std.Tape, matching the exact test root name, and cannot be combined with -k, targets, or tags.",
        playground: null,
      },
      {
        id: "tv-07",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "deterministic-tests-services",
          title: "Deterministic tests with services and MemFs",
          section: "Services make tests deterministic",
        },
        learn: {
          title: "Per-provide state isolation for test layers",
          summary:
            "Stateful test layers such as std.sys.MemFs, std.sys.Clock.Test, std.sys.Env.Test, and std.sys.Stdio.Capture construct fresh state for every provide block that names them. Opening a nested provide isolates the inner block and restores the outer state on exit.",
          bullets: [
            "Fresh state is per provide block, not per test function.",
            "Nested provide { std.sys.Env.Test } does not see variables set in the outer Env.Test.",
            "Stateless layers like Clock.Fixed, Random.Fixed, and Fs.Empty have no state to reset.",
          ],
          snippet:
            "provide { std.sys.Env.Test } {\n    std.sys.Env.Test.set(\"MODE\", \"outer\")\n    provide { std.sys.Env.Test } {\n        assert std.sys.Env.var(\"MODE\") == .None\n    }\n    assert std.sys.Env.var(\"MODE\") == .Some(\"outer\")\n}",
        },
        prompt:
          "Inside a provide { std.sys.Env.Test } block where MODE is set to \"outer\", you open a nested provide { std.sys.Env.Test } block. What does std.sys.Env.var(\"MODE\") return inside the inner block?",
        code: null,
        options: [
          ".None, because each stateful provide block starts with fresh state and restores the outer state on exit.",
          ".Some(\"outer\"), because stateful layers are shared across the entire test.",
          "A compile error because shadowing Env.Test is forbidden.",
          ".Some(\"\"), because Env.Test inherits keys but clears their values.",
        ],
        answer: 0,
        explanation:
          "Stateful layers such as Env.Test, MemFs, Clock.Test, and Stdio.Capture create fresh state for each provide block. Inside the nested provide, MODE is .None, and once the inner block exits, the outer Env.Test state (with MODE == \"outer\") is restored.",
        playground: null,
      },
      {
        id: "tv-08",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "deterministic-tests-services",
          title: "Deterministic tests with services and MemFs",
          section: "Scratch directories with TempDir",
        },
        learn: {
          title: "Linear cleanup with std.r#test.TempDir",
          summary:
            "TempDir is a linear handle to a real temporary directory created under the resolved temp root. Because it is linear, every handle must be consumed exactly once by close, close_quiet, or keep.",
          bullets: [
            "Use defer std.r#test.TempDir.close_quiet(move dir) to clean up on normal or failing exits.",
            "TempDir.join rejects empty, absolute, NUL, and .. path components with Invalid.",
            "TempDir.keep(move dir) consumes the handle without deleting the directory and returns its path.",
          ],
          snippet:
            "provide { std.sys.SystemFs, std.sys.SystemEnv } {\n    let dir = std.r#test.TempDir.with_prefix(\"demo\")?\n    defer std.r#test.TempDir.close_quiet(move dir)\n    let path = std.r#test.TempDir.join(dir, \"note.txt\")?\n    std.sys.write_text(path, \"hi\")?\n}",
        },
        prompt:
          "What does std.r#test.TempDir.keep(move dir) do?",
        code:
          "let dir = std.r#test.TempDir.with_prefix(\"case\")?\nlet kept: str = std.r#test.TempDir.keep(move dir)",
        options: [
          "Copies the directory into MemFs and deletes the real directory.",
          "Marks the directory read-only and still deletes it when the test finishes.",
          "Clones the linear TempDir handle so both the test and caller can close it.",
          "Consumes the linear handle without removing the directory and returns its canonical path as a str.",
        ],
        answer: 3,
        explanation:
          "TempDir is linear, so it must be consumed by close, close_quiet, or keep. TempDir.keep(move dir) satisfies linearity without removing the directory on disk and returns its canonical path so the caller can inspect or remove it later.",
        playground: null,
      },
      {
        id: "tv-09",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "model-checking-verify",
          title: "Model checking with verify",
          section: "Prove the airlock with try_explore",
        },
        learn: {
          title: "Distinguishing Proof verdicts in verify",
          summary:
            "verify drivers share a single Proof verdict vocabulary: Proved, Bounded, Sampled, Violated, and Unknown. Exhaustive model checking requires Proved, while Bounded (hit max_states or max_depth) and Sampled (random trials) are never proofs.",
          bullets: [
            "Proof.assert_proved() accepts only Proved and rejects Bounded, Sampled, Violated, and Unknown.",
            "Proof.assert_ok() accepts Proved or Sampled, which suits verify.property and randomized campaigns.",
            "Use try_explore when you want to inspect a Bounded verdict instead of letting explore fail.",
          ],
          snippet:
            "let report = model.try_explore(.{ name: \"airlock\" })\nlet assert .Proved { stats: .Graph { states, .. } } = report.verdict\nassert states == 8u64",
        },
        prompt:
          "Which statement accurately describes Proof.assert_proved() and Proof.assert_ok() in the verify package?",
        code: null,
        options: [
          "Both assert_proved() and assert_ok() accept Bounded when max_states is at least 1000.",
          "assert_proved() accepts only Proved; assert_ok() accepts Proved or Sampled and rejects Bounded, Violated, and Unknown.",
          "assert_ok() accepts Unknown verdicts as long as no counterexample was found.",
          "assert_proved() accepts Sampled when shrink_replays is 0.",
        ],
        answer: 1,
        explanation:
          "In verify, a Bounded or Sampled verdict is never a proof. Proof.assert_proved() requires Proved strictly (used by Spec.explore). Proof.assert_ok() accepts Proved or Sampled so property tests and campaigns can pass on sampled evidence, while still rejecting Bounded, Violated, and Unknown.",
        playground: null,
      },
      {
        id: "tv-10",
        type: "code",
        difficulty: "hard",
        lesson: {
          slug: "model-checking-verify",
          title: "Model checking with verify",
          section: "Mutation gates",
        },
        learn: {
          title: "Checking that broken models fail with verify.breaks",
          summary:
            "A proof that never fails might have weak invariants or unreachable bugs. verify.breaks(mutant, proof, op:, kind:) expects Proof.Violated matching the specified failure id and returns a BreakVerdict (.Caught, .WrongFailure, or .Survived).",
          bullets: [
            "Any non-Violated verdict (Proved, Bounded, Sampled, or Unknown) becomes Survived.",
            "Pinning op: and kind: stops a mutant from passing by triggering an unrelated bug.",
            "verify.assert_all_break(checks) requires at least one check and passes only when every mutant is Caught.",
          ],
          snippet:
            "let check = verify.breaks(\n    \"missing_interlock\",\n    mutant,\n    op: .Some(\"doors\"),\n    kind: .Some(verify.FailureKind.Custom(\"both-open\")),\n)\ncheck.assert_caught()",
        },
        prompt:
          "What BreakVerdict does verify.breaks return if the mutant's verdict is Proof.Bounded instead of Proof.Violated?",
        code:
          "let mutant = spec.try_explore(.{ name: \"m\", max_states: 4 }).verdict\nlet check = verify.breaks(\"m\", mutant, op: .Some(\"doors\"), kind: .Some(.Custom(\"both-open\")))",
        options: [
          "BreakVerdict.Caught, because the state space ran out.",
          "BreakVerdict.WrongFailure, because no failure id was recorded.",
          "BreakVerdict.Survived, because any non-Violated verdict (including Bounded, Sampled, Proved, or Unknown) is reported as Survived.",
          "It panics immediately before returning a BreakVerdict.",
        ],
        answer: 2,
        explanation:
          "verify.breaks expects Proof.Violated. Any non-Violated verdict - Proved, Bounded, Sampled, or Unknown - is reported as Survived. WrongFailure is only used when the mutant did fail with Violated, but with a different op or kind than pinned.",
        playground: null,
      },
    ],
  },
  {
    id: "concurrency",
    title: "Structured Concurrency",
    description:
      "Write race-free concurrent Blood with structured scopes, fork/join, race and race_ok, cooperative cancellation, with_timeout, channels, Mutex, Atomic, Shared, PoolTasks, and deterministic VM scheduling.",
    difficulty: "Advanced",
    lessons: [
      { slug: "tasks-structured-scopes", title: "Tasks and structured scopes" },
      { slug: "racing-cancellation-timeouts", title: "Racing, cancellation, and timeouts" },
      { slug: "channels-mutex-atomics-shared", title: "Channels, Mutex, atomics, and Shared" },
      { slug: "pools-deterministic-scheduling", title: "Pools and deterministic scheduling" },
    ],
    questions: [
      {
        id: "cc-01",
        type: "error",
        difficulty: "easy",
        lesson: {
          slug: "tasks-structured-scopes",
          title: "Tasks and structured scopes",
          section: "Tasks and the Tasks service",
        },
        learn: {
          title: "Linear Task handles must be joined or canceled",
          summary:
            "fork { expr } inside a scope returns a linear Task<T, E> handle. Every task handle must be consumed with Task.join, Task.join_ok, or Task.cancel before leaving the scope.",
          bullets: [
            "Leaving a Task<T, E> unjoined fails compilation with linear_not_consumed.",
            "Task.is_finished(t) borrows without consuming, so you still must call join or cancel.",
            "Task.cancel requires both T and E to be discardable; linear results must be joined.",
          ],
          snippet:
            "scope {\n    let a = fork { 20u64 }\n    let b = fork { 22u64 }\n    std.tasks.Task.join_ok(move a) + std.tasks.Task.join_ok(move b)\n}",
        },
        prompt: "Why does the compiler reject this scope block?",
        code:
          "scope {\n    let a = fork { 20u64 }\n    let b = fork { 22u64 }\n    std.tasks.Task.join_ok(move a)\n}",
        options: [
          "You cannot fork two tasks in the same scope without max_concurrency.",
          "Task.join_ok only works on fallible tasks that return Result.",
          "Task handle b is linear and is never consumed by join, join_ok, or cancel (linear_not_consumed).",
          "fork requires PoolTasks to be provided inside the scope itself.",
        ],
        answer: 2,
        explanation:
          "fork creates a linear Task<T, E> handle. Because b is never joined or canceled, the compiler refuses it with linear_not_consumed. join_ok is for infallible tasks (use join for fallible ones), and scopes do not require max_concurrency.",
        playground: null,
      },
      {
        id: "cc-02",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "tasks-structured-scopes",
          title: "Tasks and structured scopes",
          section: "Scopes wait for every task",
        },
        learn: {
          title: "Task.cancel cancels the entire enclosing scope",
          summary:
            "In Blood 0.0.27 there is no per-task cancellation. Calling Task.cancel(move t) marks the task's entire enclosing scope canceled, wakes cancellation-aware waits in that scope, and returns without joining.",
          bullets: [
            "To cancel an independent group of work, put it inside its own nested scope { ... }.",
            "Canceling an outer scope cancels descendant scopes, while canceling an inner scope does not cancel its parent.",
            "Even after cancellation, scope exit still waits for every task to finish its cleanup.",
          ],
          snippet:
            "scope {\n    // outer work unaffected\n    scope {\n        let t = fork { work()? }\n        std.tasks.Task.cancel(move t)\n    }\n}",
        },
        prompt:
          "If two tasks a and b are forked in the same scope and you call Task.cancel(move a), what happens to task b?",
        code: null,
        options: [
          "Task b's scope is also marked canceled because Task.cancel cancels the entire enclosing scope, not just one task.",
          "Task b is unaffected because Blood tracks cancellation per task handle.",
          "Task b is immediately aborted without running its defer blocks.",
          "Task.cancel blocks until both a and b have finished before returning.",
        ],
        answer: 0,
        explanation:
          "There is no per-task cancellation in Blood 0.0.27. Task.cancel(move a) marks the entire enclosing scope canceled (affecting sibling b too), wakes cancellation-aware waits, and returns without joining. Scope exit still waits for cleanup and defers to finish.",
        playground: null,
      },
      {
        id: "cc-03",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "tasks-structured-scopes",
          title: "Tasks and structured scopes",
          section: "What fork captures and shares",
        },
        learn: {
          title: "Capture rules for fork closures",
          summary:
            "fork bodies are concurrent closures. Plain bits are snapshotted by value, and borrowed captures must be Shareable. Moving a non-copy or linear outer local into a concurrent arm is rejected at compile time.",
          bullets: [
            "Moving a non-copy or linear outer local into fork triggers worker_violation.",
            "Borrow Shareable state like Mutex, Atomic, or Shared across scoped forks instead.",
            "Transfer ownership via std.sync.Channel<T>, or return a Portable value from the task.",
          ],
          snippet:
            "let hits = std.sync.Atomic.new<u64>(0u64)\nscope {\n    let a = fork { let _ = hits.fetch_add(1u64, std.sync.Ordering.AcqRel) }\n    let _ = a.join()\n}",
        },
        prompt:
          "Which compiler error occurs if you try to move a non-copy or linear outer local variable directly into a fork { ... } body, even if its type is Portable?",
        code: null,
        options: [
          "linear_not_consumed",
          "dbg_in_external",
          "test_engine_unavailable",
          "worker_violation",
        ],
        answer: 3,
        explanation:
          "Moving a non-copy or linear outer local into a concurrent arm like fork is rejected with worker_violation, even when the type is Portable. Use a Shareable borrow (Mutex, Atomic, Shared), send ownership through a Channel<T>, or pass it as a plain value/return result.",
        playground: null,
      },
      {
        id: "cc-04",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "racing-cancellation-timeouts",
          title: "Racing, cancellation, and timeouts",
          section: "Race to the first result",
        },
        learn: {
          title: "race vs race_ok error handling",
          summary:
            "race { a, b } returns the very first result - whether value or error - and cancels the remaining arms. race_ok { a, b } ignores failing arms while others keep running, returning the first success or the first error in source order if every arm fails.",
          bullets: [
            "Both race and race_ok cancel losing arms and wait for their cleanup before returning.",
            "With race, a fast error wins the race and cancels a slower arm that would succeed.",
            "With race_ok, when all arms fail, the first error in source order is raised.",
          ],
          snippet:
            "let winner: u64 = race_ok {\n    { fail ArmError { code: 1 } },\n    41u64,\n}",
        },
        prompt: "What does this expression evaluate to?",
        code:
          "let code: u64 = try {\n    let _: u64 = race_ok {\n        { std.tasks.sleep(std.time.millis(20))?; fail ArmError { code: 7 } },\n        { fail ArmError { code: 9 } },\n    }\n    0u64\n} catch {\n    ArmError { code } => code\n}",
        options: [
          "9, because the second arm failed first.",
          "7, because when every arm fails, race_ok raises the first error in source order.",
          "0, because race_ok suppresses errors when all arms fail.",
          "std.tasks.Cancelled, because the second arm canceled the first.",
        ],
        answer: 1,
        explanation:
          "In race_ok, a failing arm does not cancel its siblings. When every arm fails, race_ok raises the first error in source order (code 7), regardless of which arm finished failing first in time.",
        playground: null,
      },
      {
        id: "cc-05",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "racing-cancellation-timeouts",
          title: "Racing, cancellation, and timeouts",
          section: "Cancellation tokens and what they wake",
        },
        learn: {
          title: "Which waits are woken by cancellation",
          summary:
            "Cancellation in Blood is cooperative. Waits like std.tasks.sleep, CancelToken.wait, and Channel.recv/send wake on cancellation, whereas synchronization primitives like Mutex.with, Semaphore.acquire, Latch.wait, and Barrier.wait do not.",
          bullets: [
            "Woken: std.tasks.sleep, CancelToken.wait/wait_timeout, WaitFlag.wait_cancel, Channel.recv/send.",
            "Not woken: Mutex.with, Shared.with_mutex, Semaphore.acquire, Latch.wait, Barrier.wait.",
            "Use acquire_timeout or wait_timeout on semaphores and latches to avoid hanging on cancellation.",
          ],
          snippet:
            "// Prefer bounded waits for non-cancellable primitives:\n// Semaphore.acquire_timeout(n, duration)\n// Latch.wait_timeout(duration)",
        },
        prompt:
          "Which of these waits is NOT woken when its enclosing scope is canceled?",
        code: null,
        options: [
          "std.tasks.sleep",
          "Channel.recv",
          "Semaphore.acquire",
          "CancelToken.wait",
        ],
        answer: 2,
        explanation:
          "Semaphore.acquire, Latch.wait, Barrier.wait, Mutex.with, and Shared.with_mutex are not cancellation-aware waits. std.tasks.sleep, CancelToken.wait, WaitFlag.wait_cancel, and Channel.recv/send do wake on cancellation. Use Semaphore.acquire_timeout when you need a bounded wait.",
        playground: null,
      },
      {
        id: "cc-06",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "racing-cancellation-timeouts",
          title: "Racing, cancellation, and timeouts",
          section: "Timeouts and deadlines",
        },
        learn: {
          title: "Deadlines and parent cancellation in with_timeout",
          summary:
            "with_timeout(d) { ... } cancels its body and fails std.tasks.Timeout if the deadline expires first. If the duration is zero or negative, it fails Timeout immediately without running the body at all.",
          bullets: [
            "Zero or negative Duration fails std.tasks.Timeout immediately without executing the body.",
            "If the enclosing parent scope is canceled, the body sees std.tasks.Cancelled rather than Timeout.",
            "Deadline cancellation requires concurrent Tasks (VM fibers with --engine vm or native PoolTasks).",
          ],
          snippet:
            "let outcome: u64 = try {\n    with_timeout(std.time.millis(25)) {\n        std.tasks.sleep(std.time.seconds(5))?\n        1u64\n    }\n} catch {\n    std.tasks.Timeout {} => 2u64\n    std.tasks.Cancelled {} => 3u64\n}",
        },
        prompt:
          "If the enclosing parent scope is canceled while with_timeout(std.time.seconds(10)) is running, which error propagates?",
        code: null,
        options: [
          "std.tasks.Cancelled, because parent cancellation is reported as cancellation rather than a timeout.",
          "std.tasks.Timeout, because with_timeout converts every abort into Timeout.",
          "The body's last computed value before cancellation.",
          "No error; with_timeout masks parent cancellation until the deadline expires.",
        ],
        answer: 0,
        explanation:
          "Parent cancellation is reported as std.tasks.Cancelled, not std.tasks.Timeout. Only an expired deadline (or a zero/negative duration) raises Timeout. Catching both variants keeps timeout handling accurate.",
        playground: null,
      },
      {
        id: "cc-07",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "channels-mutex-atomics-shared",
          title: "Channels, Mutex, atomics, and Shared",
          section: "Channels move values between tasks",
        },
        learn: {
          title: "Avoiding deadlocks with bounded channels",
          summary:
            "std.sync.Channel<T> is a linear, thread-safe MPMC FIFO queue. Two ordering rules prevent most channel deadlocks when joining producers and consumers.",
          bullets: [
            "Close producer inputs before joining consumers so recv wakes with ChannelClosed.",
            "Drain or release bounded outputs before joining senders/tasks that may be blocked in send.",
            "Consume the linear Channel<T> with into_vec, close_drain, or release.",
          ],
          snippet:
            "ch.close()\nlet _ = producer.join()\nlet remaining = std.sync.Channel.into_vec<u64>(move ch)",
        },
        prompt:
          "Which ordering rule prevents deadlocks when tearing down a pipeline with a bounded std.sync.Channel<T>?",
        code: null,
        options: [
          "Join consumers first before closing producer inputs, so consumers can finish cleanly.",
          "Never call close() on a bounded channel; let scope exit close it automatically.",
          "Hold a Mutex while calling ch.send() so producers cannot race on the buffer.",
          "Close producer inputs before joining consumers, and drain or release bounded outputs before joining tasks that may be blocked in send.",
        ],
        answer: 3,
        explanation:
          "A scope cannot rescue a join that waits on a task blocked in send or recv. Close producer inputs so consumers stop waiting on recv, and drain or release bounded outputs before joining tasks that could be blocked in send.",
        playground: null,
      },
      {
        id: "cc-08",
        type: "code",
        difficulty: "hard",
        lesson: {
          slug: "channels-mutex-atomics-shared",
          title: "Channels, Mutex, atomics, and Shared",
          section: "Mutex guards mutable state",
        },
        learn: {
          title: "Mutex, Shared, and Atomic ownership properties",
          summary:
            "Mutex<T> is an inline, movable, linear lock with no heap allocation. Atomic<T> is an inline, affine @interior_mut cell for Copy ints/bools. Shared<T> is a linear atomic-RC heap handle for state that must outlive a lexical scope.",
          bullets: [
            "Re-entering a Mutex<T> from the same task traps rather than deadlocking.",
            "Mutex.with unlocks and stores the value back on both normal return and failure.",
            "Atomic<T> is affine (not linear) and marked @interior_mut, so .clone() is refused.",
          ],
          snippet:
            "let m = std.sync.Mutex.new<u64>(10u64)\nlet got = m.with(|mut v: u64| -> u64 { v = v + 32u64; v })\nassert std.sync.Mutex.into_inner<u64>(move m) == 42u64",
        },
        prompt:
          "What happens if a task already inside m.with(...) calls m.with(...) again on the same std.sync.Mutex?",
        code:
          "let m = std.sync.Mutex.new<u64>(1u64)\nm.with(|mut _a: u64| -> () {\n    m.with(|mut _b: u64| -> () { () })\n})",
        options: [
          "It succeeds because Blood mutexes are re-entrant by default.",
          "It traps rather than deadlocking.",
          "It returns .None from the inner call.",
          "It spins until another task unlocks m.",
        ],
        answer: 1,
        explanation:
          "Re-entering a std.sync.Mutex from the same task traps rather than deadlocking. A trap caught by an enclosing @export frame can poison the lock permanently, so prefer normal failures over traps inside critical sections. (try_with returns Option<R> without waiting when another holder has the lock.)",
        playground: null,
      },
      {
        id: "cc-09",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "pools-deterministic-scheduling",
          title: "Pools and deterministic scheduling",
          section: "Deterministic scheduling and virtual time",
        },
        learn: {
          title: "Tasks.Deterministic and SimClock under VM vs native",
          summary:
            "std.tasks.Tasks.Deterministic provides cooperative fibers and virtual time under blood test --engine vm, seeded by std.tasks.fiber_seed(seed). When run natively, forks execute inline on the calling thread and SimClock stays at zero.",
          bullets: [
            "Under --engine vm, std.tasks.sleep and SimClock advance together in virtual time instantly.",
            "Natively, Tasks.Deterministic runs inline with width() == 1 and carrier_limit() == 64.",
            "Use std.sys.Clock.Test when you need a manually driven test clock under PoolTasks.",
          ],
          snippet:
            "provide { std.tasks.Tasks = std.tasks.Tasks.Deterministic, std.tasks.SimClock } {\n    std.sys.Clock.sleep(std.time.seconds(3600))\n    assert std.sys.Clock.now() == 3_600_000_000_000u64\n}",
        },
        prompt:
          "What does std.sys.Clock.now() return after std.sys.Clock.sleep(std.time.seconds(3600)) under Tasks.Deterministic and SimClock when run NATIVELY (without --engine vm)?",
        code: null,
        options: [
          "3_600_000_000_000u64 after sleeping one real hour.",
          "3_600_000_000_000u64 immediately.",
          "0u64, because without --engine vm, SimClock stays at zero and skips sleeps.",
          "It fails with test_engine_unavailable at runtime.",
        ],
        answer: 2,
        explanation:
          "Under --engine vm, SimClock moves in virtual time and returns 3_600_000_000_000u64 instantly. Natively (without --engine vm), Tasks.Deterministic forks run inline, width() is 1, and SimClock stays at zero and skips sleeps. Use --engine vm for virtual-time tests, or Clock.Test for manual clocks on PoolTasks.",
        playground: null,
      },
      {
        id: "cc-10",
        type: "code",
        difficulty: "hard",
        lesson: {
          slug: "pools-deterministic-scheduling",
          title: "Pools and deterministic scheduling",
          section: "Parallel loops and bounded work combinators",
        },
        learn: {
          title: "Bounded parallel combinators and cancellation",
          summary:
            "std.tasks offers array-shaped parallel combinators with different cancellation behaviors. Knowing which ones stop claiming new work on cancellation prevents wasted work or surprising missing slots.",
          bullets: [
            "for_n_bounded preserves order and fills every slot even if the enclosing scope is canceled.",
            "for_n_unordered stops claiming new indices once the enclosing scope is canceled.",
            "all_n cancels and joins siblings on the first Err; race_n_ok cancels on the first Ok (or returns lowest-index Err if all fail).",
            "Keep Waker.wake() and Waker.release() outside mutex critical sections (lockdep defect).",
          ],
          snippet:
            "let out: Vec<u64> = provide { std.tasks.PoolTasks } {\n    std.tasks.for_n_bounded<u64>(10u64, 3u64, |i: u64| -> u64 { i * 2u64 })\n}",
        },
        prompt:
          "Which std.tasks combinator stops claiming new indices once the enclosing scope is canceled?",
        code: null,
        options: [
          "for_n_unordered",
          "for_n_bounded",
          "par_for",
          "par_for_chunks_mut",
        ],
        answer: 0,
        explanation:
          "for_n_unordered uses dynamic indices and stops claiming new indices once the enclosing scope is canceled. By contrast, for_n_bounded fills every slot even when canceled, par_for visits every item even when canceled, and par_for_chunks_mut skips no chunk on cancellation.",
        playground: null,
      },
    ],
  },
];
