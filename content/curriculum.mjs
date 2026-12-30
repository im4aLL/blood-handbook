/**
 * Canonical curriculum for the Blood Handbook site.
 * Order of parts and lessons defines navigation, sidebar groups, and prev/next links.
 */
export const parts = [
  {
    id: "start-here",
    name: "Start here",
    summary: "Install the toolchain, learn the everyday verbs, and understand a Blood project.",
    lessons: [
      {
        slug: "install-blood",
        title: "Install Blood and run your first program",
        summary: "Install the Blood toolchain, confirm your platform prerequisites, and run your first tested program with blood new, blood test, and blood run.",
      },
      {
        slug: "tour-the-toolchain",
        title: "Tour the toolchain",
        summary: "Learn the verbs that drive daily work: new, check, test, run, build, lint, show, map, bench, profile, pkg, and guide.",
      },
      {
        slug: "blood-project-layout",
        title: "Understand a Blood project",
        summary: "Understand package.blood, namespace files, entry points, tests, and the cache so every project you create has a predictable shape.",
      },
    ],
  },
  {
    id: "language-core",
    name: "Language core",
    summary: "Syntax, values, control flow, data modeling, generics, traits, derives, and refinement types.",
    lessons: [
      {
        slug: "files-namespaces-visibility",
        title: "Files, namespaces, and visibility",
        summary: "Organize code across files with namespaces, dot paths, pub and priv, and the visibility rules that decide what belongs to a file, a namespace, or a package.",
      },
      {
        slug: "values-types-variables",
        title: "Values, types, and variables",
        summary: "Primitives, tuples, arrays, slices, strings, views, defaults, and the let bindings that hold them, plus how numeric conversions work without as.",
      },
      {
        slug: "operators-strings-formatting",
        title: "Operators, strings, and formatting",
        summary: "Arithmetic, comparison, logical and range operators, string templates, raw strings, interpolation rules, and building text without the + operator.",
      },
      {
        slug: "control-flow",
        title: "Control flow: if, match, and loops",
        summary: "Branches as expressions, exhaustive match basics, if-is bindings, for over ranges and collections, loop-continue recursions, and exits through break and return.",
      },
      {
        slug: "functions-methods-closures",
        title: "Functions, methods, and closures",
        summary: "Function signatures, tail returns, methods on types, labeled struct arguments, closures that borrow or capture, and stored function pointers.",
      },
      {
        slug: "structs-defaults-update",
        title: "Structs, defaults, and update syntax",
        summary: "Define records with default fields, shorthand construction, struct update syntax, nested values, methods, and recursive data through Vec or Box.",
      },
      {
        slug: "enums-pattern-matching",
        title: "Enums and pattern matching",
        summary: "Model alternatives with enums, match exhaustively with guards and nested patterns, destructure structs and tuples, and use Option and Result variants cleanly.",
      },
      {
        slug: "option-result",
        title: "Option, Result, and fallible values",
        summary: "Work with Option and Result values directly: is checks, let-else, unwrap_or, map, ?, ??, and catch blocks.",
      },
      {
        slug: "collections",
        title: "Collections: arrays, slices, Vec, Map, and Set",
        summary: "Use arrays, slices, Vec, Map, Set, and OrderedMap: ownership on access, views versus clones, iteration, sorting, and capacity reuse.",
      },
      {
        slug: "text-unicode",
        title: "Text and Unicode",
        summary: "Understand str as UTF-8, byte and char access, slicing boundaries, chars, lines, split, join, trimming, and text show and parse helpers.",
      },
      {
        slug: "generics-traits",
        title: "Generics and traits",
        summary: "Write generic functions and data types, infer type arguments, declare traits and operator traits, and use Discard and linear bounds.",
      },
      {
        slug: "derives",
        title: "Derives and compile-time code generation",
        summary: "Generate behavior with @derive for Copy, Eq, Show, Json, cli.Command, http.Api, and your own compile-time derive functions.",
      },
      {
        slug: "refinement-types",
        title: "Refinement types",
        summary: "Constrain values with where types, the .check constructor, runtime validation, and how refinement types improve APIs.",
      },
    ],
  },
  {
    id: "ownership-memory",
    name: "Ownership and memory",
    summary: "Borrows, mut and move, views, the clone ladder, linear types, and byte buffers.",
    lessons: [
      {
        slug: "ownership-borrowing",
        title: "Ownership and borrowing",
        summary: "Blood's ownership model: parameters borrow, let bindings are mutable, moves transfer ownership, and the compiler rejects use after move.",
      },
      {
        slug: "mut-move-views",
        title: "Mut, move, and views",
        summary: "Exclusive mut borrows, move parameters, view types, calling conventions at call sites, and when views must become owned values.",
      },
      {
        slug: "clones-clone-ladder",
        title: "Clones and the clone ladder",
        summary: "Clone only when you mean to own: .clone() on views, .to_owned() on view T, .to_vec() on slices, and the zero-RC buffer rules.",
      },
      {
        slug: "linear-types-box-shared",
        title: "Linear types, Box, and Shared",
        summary: "Linear types that must be consumed once, Box for recursion, Shared and Channel reference counting, and linear Vec operations.",
      },
      {
        slug: "bytes-buffers-utf8",
        title: "Bytes, buffers, and UTF-8",
        summary: "Bytes versus [u8] versus str, what copies and what borrows, UTF-8 validation, reading input, and writing bytes without leaks.",
      },
    ],
  },
  {
    id: "effects-errors",
    name: "Effects and errors",
    summary: "Services, failures, provide, error handling, cleanup, main, and diagnostics.",
    lessons: [
      {
        slug: "services-needs-fails-provide",
        title: "Services: needs, fails, and provide",
        summary: "Declare the services a function needs, the errors it fails with, and provide concrete or test services at the call boundary.",
      },
      {
        slug: "error-handling",
        title: "Error handling with ?, ??, catch, and try",
        summary: "Propagate with ?, supply defaults with ??, catch specific failures, join patterns, and rethrow other errors cleanly.",
      },
      {
        slug: "cleanup-defer-errdefer-budgets",
        title: "Cleanup: defer, errdefer, and budgets",
        summary: "Release resources with defer and errdefer and use @budget to catch hidden heap allocations in hot paths and tests.",
      },
      {
        slug: "main-args-env-exit-codes",
        title: "Main, arguments, environment, and exit codes",
        summary: "Write main programs: exit codes, std.os.args, environment variables, stdin and stdout, and the Host service bundle.",
      },
      {
        slug: "diagnostics-traps-gotchas",
        title: "Diagnostics, traps, and gotchas",
        summary: "Read Blood diagnostics, understand traps versus failures, and avoid the everyday mistakes listed in the official traps guide.",
      },
    ],
  },
  {
    id: "testing-verification",
    name: "Testing and verification",
    summary: "Unit tests, property tests, deterministic services, model checking, and incremental builds.",
    lessons: [
      {
        slug: "unit-tests-asserts-dbg",
        title: "Unit tests, asserts, and dbg",
        summary: "Write test blocks, use assert and dbg, target tests with filters and seeds, and read test runner output.",
      },
      {
        slug: "property-tests-shrinking",
        title: "Property-based tests and shrinking",
        summary: "Accept generated seed and Tape arguments in tests, draw random values, and let the runner shrink failures to small examples.",
      },
      {
        slug: "deterministic-tests-services",
        title: "Deterministic tests with services and MemFs",
        summary: "Replace Fs, Clock, Random, and task scheduling with in-memory or deterministic services so tests stay fast and repeatable.",
      },
      {
        slug: "model-checking-verify",
        title: "Model checking with verify",
        summary: "Use the verify library to explore every reachable state of a finite model and prove invariants such as mutual exclusion.",
      },
      {
        slug: "incremental-builds-test-selection",
        title: "Incremental builds and test selection",
        summary: "How Blood reuses type checks and skips unaffected tests, how to read incremental results, and how to keep builds fast.",
      },
    ],
  },
  {
    id: "concurrency",
    name: "Concurrency",
    summary: "Structured tasks, racing, cancellation, channels, synchronization, and pools.",
    lessons: [
      {
        slug: "tasks-structured-scopes",
        title: "Tasks and structured scopes",
        summary: "Run work concurrently in structured scopes that wait for every task, including cleanup after cancellation.",
      },
      {
        slug: "racing-cancellation-timeouts",
        title: "Racing, cancellation, and timeouts",
        summary: "Race tasks, take the first success, cancel the rest, and apply time limits with structured cleanup.",
      },
      {
        slug: "channels-mutex-atomics-shared",
        title: "Channels, Mutex, atomics, and Shared",
        summary: "Pass values through channels, share state with Mutex and Shared, and use atomics for lock-free counters.",
      },
      {
        slug: "pools-deterministic-scheduling",
        title: "Pools and deterministic scheduling",
        summary: "Use PoolTasks for bounded parallelism, deterministic task services for tests, and scheduling that stays reproducible.",
      },
    ],
  },
  {
    id: "packages-std",
    name: "Packages and the standard library",
    summary: "Manifests, dependencies, workspaces, std, first-party packages, and toolchain versions.",
    lessons: [
      {
        slug: "packages-dependencies-workspaces",
        title: "Packages, dependencies, and workspaces",
        summary: "Create package manifests, add dependencies with blood pkg, inspect packages offline, and organize multi-package workspaces.",
      },
      {
        slug: "std-tour",
        title: "Standard library tour",
        summary: "A working tour of std: text, num, bytes, json, time, path, enc, url, compress, rand, mime, sort, iter, and more.",
      },
      {
        slug: "first-party-packages",
        title: "First-party packages and libraries",
        summary: "Discover the batteries-included packages for HTTP, SQL, native UI, TUIs, logging, metrics, regex, data formats, and verification.",
      },
      {
        slug: "toolchain-versions-upgrades",
        title: "Toolchain versions, updates, and rewrites",
        summary: "Pin compiler versions, update the toolchain, preview rewrites across releases, and keep dependencies current.",
      },
    ],
  },
  {
    id: "professional-practice",
    name: "Professional practice",
    summary: "Style, naming, performance, FFI, and WebAssembly targets.",
    lessons: [
      {
        slug: "style-naming-structure",
        title: "Style, naming, and project structure",
        summary: "Apply Blood's prefer and avoid idioms, canonical naming vocabulary, package layout, and visibility rules to code others can maintain.",
      },
      {
        slug: "performance-bench-profiling",
        title: "Performance: benchmarks, profiling, and SIMD",
        summary: "Profile hot paths, write benchmarks, use @budget and @overflow, inspect hidden clones, and reach for SIMD without unsafe code.",
      },
      {
        slug: "ffi-c-abi-libraries",
        title: "FFI, C ABI, and libraries",
        summary: "Declare C functions, manage extern services and @export, use @ptr for slices, and build libraries that other languages can link.",
      },
      {
        slug: "wasm-browser-targets",
        title: "WebAssembly and browser targets",
        summary: "Compile Blood for WebAssembly, keep modules small, call JavaScript APIs, and ship a browser demo.",
      },
    ],
  },
  {
    id: "capstones",
    name: "Capstones",
    summary: "End-to-end builds that combine the language, effects, packages, and testing.",
    lessons: [
      {
        slug: "capstone-cli",
        title: "Capstone: Build a command-line app",
        summary: "Build a complete command-line application from argument parsing to file IO, JSON output, tests, and a release binary.",
      },
      {
        slug: "capstone-json-api",
        title: "Capstone: Build a JSON API and web service",
        summary: "Design and test a JSON HTTP service with typed handlers, routing, error responses, and SQL persistence.",
      },
      {
        slug: "capstone-web-framework",
        title: "Capstone: Build a web framework on http primitives",
        summary: "Build a small web framework on Blood's HTTP and derive primitives: routing, middleware layers, request context, and testable services.",
      },
      {
        slug: "capstone-native-ui",
        title: "Capstone: Build a native UI and terminal app",
        summary: "Create a native desktop UI with pkg/ui and a terminal interface with pkg/tui and pkg/terminal.",
      },
      {
        slug: "capstone-wasm-browser",
        title: "Capstone: Run Blood in the browser with WebAssembly",
        summary: "Compile a Blood module to WebAssembly and drive a canvas visualization from the browser.",
      },
    ],
  },
  {
    id: "reference",
    name: "Reference",
    summary: "Syntax, standard library signatures, vocabulary, and upgrade notes.",
    lessons: [
      {
        slug: "syntax-quick-reference",
        title: "Syntax quick reference",
        summary: "A compact reference for Blood syntax, declarations, types, ownership modes, effects, pattern matching, and loops.",
      },
      {
        slug: "std-cheat-sheet",
        title: "Standard library cheat sheet",
        summary: "Everyday std signatures and idioms in one searchable reference page.",
      },
      {
        slug: "glossary-upgrade-notes",
        title: "Glossary and upgrade notes",
        summary: "Canonical Blood vocabulary, pre-alpha warnings, known gaps, and the upgrade workflow.",
      },
    ],
  },
];

/**
 * Flat lesson list in curriculum order, enriched with part info and neighbors.
 * @returns {Array<object>}
 */
export function getLessons() {
  const flat = [];
  for (const part of parts) {
    for (const lesson of part.lessons) {
      flat.push({ ...lesson, partId: part.id, partName: part.name });
    }
  }
  return flat.map((lesson, index) => ({
    ...lesson,
    index,
    prev: index > 0 ? flat[index - 1] : null,
    next: index < flat.length - 1 ? flat[index + 1] : null,
  }));
}

/**
 * Find a part by id.
 * @param {string} id
 */
export function getPart(id) {
  return parts.find((part) => part.id === id);
}
