export const tracks = [
  {
    id: "start-and-namespaces",
    title: "Namespaces & Project Basics",
    description:
      "Learn how Blood organizes files without imports, controls visibility across files and packages, configures package.blood manifests, and runs tests and single-file scripts.",
    difficulty: "Beginner",
    lessons: [
      { slug: "files-namespaces-visibility", title: "Files, Namespaces, and Visibility" },
      { slug: "blood-project-layout", title: "Blood Project Layout" },
    ],
    questions: [
      {
        id: "sn-no-imports-dot-paths",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "files-namespaces-visibility",
          title: "Files, Namespaces, and Visibility",
          section: "Dot paths and prelude names",
        },
        learn: {
          title: "Dot paths replace imports",
          summary:
            "Blood has no import statements. Names outside the current namespace are referenced with dotted paths, while widely used @prelude items such as Vec, Option, Result, Eq, and Show resolve bare.",
          bullets: [
            "Always use dots (shop.cart.Line, std.text.join), never ::.",
            "Only @prelude types and traits resolve bare; other std items like std.text.join and std.num.parse_u64 need their full dot path.",
            "There is no use or import keyword anywhere in Blood.",
          ],
          snippet: "let parts = std.text.join(items, \",\")\nlet maybe: Option<u64> = .Some(4)",
        },
        prompt:
          "Inside namespace app.main, how do you call join from the standard library text module and declare a Vec<u64>?",
        code: null,
        options: [
          "import std.text.join at the top of the file, then call join(parts, \",\")",
          "Call std.text.join(parts, \",\") directly and write Vec<u64> bare because Vec is in @prelude",
          "Call std::text::join(parts, \",\") and write std::Vec<u64>",
          "Declare use std.text in the package.blood manifest and call join bare",
        ],
        answer: 1,
        explanation:
          "Blood has no import statements and never uses ::. Non-prelude standard library functions like std.text.join are written with their full dotted path, while @prelude types like Vec, Option, and Result resolve bare.",
        playground: null,
      },
      {
        id: "sn-manifest-required-fields",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "blood-project-layout",
          title: "Blood Project Layout",
          section: "The package manifest",
        },
        learn: {
          title: "Minimal package.blood manifest",
          summary:
            "Every Blood package has a package.blood manifest. Only the name field is required; version, entry, deps, test_deps, grants, toolchain, and src are all optional.",
          bullets: [
            "name identifies the package (up to 128 ASCII letters, digits, _, -, or .).",
            "entry selects the default pub fn main() for blood run and blood build.",
            "Libraries created with blood new mylib --lib omit entry.",
          ],
          snippet: "Package {\n    name: \"hello\"\n    version: \"0.1.0\"\n    entry: \"hello.main\"\n}",
        },
        prompt:
          "Which field is the only required field in a package.blood manifest?",
        code: null,
        options: [
          "entry",
          "version",
          "name",
          "src",
        ],
        answer: 2,
        explanation:
          "Only name is required in package.blood. version is optional (used by scaffolds and Windows PE VERSIONINFO), entry is omitted for libraries, and src defaults to the package root directory when omitted.",
        playground: null,
      },
      {
        id: "sn-namespace-not-folder",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "files-namespaces-visibility",
          title: "Files, Namespaces, and Visibility",
          section: "Namespaces and files",
        },
        learn: {
          title: "Namespaces are independent of folders",
          summary:
            "A file's folder determines which package owns it, while the namespace line inside the file determines its qualified path. One namespace can span multiple files, and one file can switch namespaces midway.",
          bullets: [
            "A namespace a.b line applies until the next namespace line or the end of the file.",
            "Omit trailing semicolons after namespace declarations.",
            "Moving a file into a subfolder does not change its namespace.",
          ],
          snippet: "namespace shop.cart\n\npub struct Line {\n    priv sku: str\n    pub qty: u64 = 1\n}",
        },
        prompt:
          "Suppose a package named shop has a file at helpers/pricing.blood that begins with `namespace shop.cart`. What is the qualified path of `pub fn tax()` inside that file?",
        code: "namespace shop.cart\n\npub fn tax(amount: u64) -> u64 {\n    amount / 10\n}",
        options: [
          "shop.cart.tax",
          "helpers.pricing.tax",
          "shop.helpers.pricing.tax",
          "shop.helpers.cart.tax",
        ],
        answer: 0,
        explanation:
          "Namespaces in Blood are not tied to folder layout. The file's location decides which package owns it, and the `namespace shop.cart` header decides the qualified path callers use: shop.cart.tax.",
        playground: null,
      },
      {
        id: "sn-priv-fn-sibling-file",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "files-namespaces-visibility",
          title: "Files, Namespaces, and Visibility",
          section: "Visibility: pub, priv, and bare items",
        },
        learn: {
          title: "Private free functions in sibling files",
          summary:
            "A priv fn declared in namespace shop.cart is visible in its own file and by its bare name in other files of the exact same namespace and package. The qualified spelling shop.cart.discount(...) belongs only to the declaring file.",
          bullets: [
            "From stock.blood (same package, same namespace shop.cart), call discount(qty) bare.",
            "Calling shop.cart.discount(qty) from stock.blood is rejected.",
            "Other namespaces cannot reach a priv fn at all, bare or qualified.",
          ],
          snippet: "namespace shop.cart\n\npub fn bulk_total(qty: u64) -> u64 {\n    qty * 3 - discount(qty)\n}",
        },
        prompt:
          "cart.blood declares `priv fn discount(qty: u64) -> u64` in `namespace shop.cart`. In sibling file stock.blood (same package and same `namespace shop.cart`), why does the line below fail to compile?",
        code: "namespace shop.cart\n\npub fn bulk_total(qty: u64) -> u64 {\n    qty * 3 - shop.cart.discount(qty)\n}",
        options: [
          "priv functions can never be called from another file, even in the same namespace",
          "stock.blood must add `import shop.cart.discount` first",
          "Subfolders are required before two files can share a namespace",
          "The qualified spelling shop.cart.discount only works in the declaring file; sibling files in the same namespace must call discount(qty) bare",
        ],
        answer: 3,
        explanation:
          "In Blood, a priv free function is accessible by its bare name in sibling files of the same namespace and package, while the qualified spelling shop.cart.discount is restricted to the declaring file.",
        playground: null,
      },
      {
        id: "sn-priv-field-read-vs-write",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "files-namespaces-visibility",
          title: "Files, Namespaces, and Visibility",
          section: "Visibility: pub, priv, and bare items",
        },
        learn: {
          title: "Private fields: package-read, namespace-write",
          summary:
            "A priv struct field has asymmetric visibility: code anywhere in the declaring package can read it, but constructing, writing, updating (..old), destructuring, or taking a mut borrow of it is restricted to the struct's exact home namespace.",
          bullets: [
            "Read a priv field: allowed anywhere in the declaring package.",
            "Build, write, update, destructure, or mut-borrow a priv field: only in the declaring package and exact same namespace.",
            "Provide a pub fn Type.new constructor so other namespaces and packages can build the struct.",
          ],
          snippet: "namespace shop.audit\n\npub fn describe(l: shop.cart.Line) -> str {\n    \"${l.sku} x${l.qty}\"\n}",
        },
        prompt:
          "In package shop, `shop.cart.Line` has `priv sku: str` and `pub qty: u64`. Which operation in `namespace shop.catalog` (same package) compiles?",
        code: "namespace shop.catalog\n\npub fn check(line: shop.cart.Line) -> bool {\n    // Which line is valid here?\n}",
        options: [
          "let copy = shop.cart.Line { sku: \"pen\", qty: 1 }",
          "let s = line.sku",
          "let updated = shop.cart.Line { qty: 2, ..line }",
          "let shop.cart.Line { sku, qty } = line",
        ],
        answer: 1,
        explanation:
          "A priv struct field can be read anywhere in the declaring package, so `line.sku` compiles in shop.catalog. Construction, struct update (`..line`), destructuring, assignment, and mut borrows are restricted to the home namespace shop.cart.",
        playground: null,
      },
      {
        id: "sn-priv-method-file-only",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "files-namespaces-visibility",
          title: "Files, Namespaces, and Visibility",
          section: "Methods, constructors, and documentation",
        },
        learn: {
          title: "Private methods are file-scoped",
          summary:
            "Unlike priv free functions (which sibling files in the same namespace can call bare), a priv method declared as `priv fn Type.method` is visible only in the single file that declares it.",
          bullets: [
            "Even dot-call syntax `line.helper()` fails from another file in the same namespace.",
            "Use `pub fn Type.method` if other files in the namespace or package need to call it.",
            "Always write pub or priv explicitly; omitted visibility is only temporarily public.",
          ],
          snippet: "priv fn Line.bulk(l: Line) -> bool {\n    l.qty >= 10\n}",
        },
        prompt:
          "cart.blood declares `priv fn Line.bulk(l: Line) -> bool` in `namespace shop.cart`. Where can `line.bulk()` be called?",
        code: null,
        options: [
          "Anywhere in package shop",
          "In any file declaring `namespace shop.cart`",
          "Only inside cart.blood",
          "Anywhere `Line` is visible because dot syntax bypasses visibility",
        ],
        answer: 2,
        explanation:
          "Visibility is stricter for methods than for bare free functions: `priv fn Line.bulk` is callable only in cart.blood, its declaring file. Even `line.bulk()` from a sibling file in the same namespace fails.",
        playground: null,
      },
      {
        id: "sn-tests-and-test-deps",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "blood-project-layout",
          title: "Blood Project Layout",
          section: "Entry points and tests",
        },
        learn: {
          title: "Where tests and test dependencies live",
          summary:
            "Tests can live inline in `test \"name\" { ... }` blocks, in sibling `foo_tests.blood` or `foo_spec.blood` files, or in `tests.blood`. Test-only dependencies such as `verify` belong in `test_deps` in package.blood.",
          bullets: [
            "A test file without an explicit batches entry gets its own batch, skipped by builds and included by tests.",
            "A dependency name cannot appear in both deps and test_deps.",
            "Sibling test files in the same namespace can call priv helpers bare.",
          ],
          snippet: "namespace hello\n\ntest \"greets from a sibling file\" {\n    assert greet() == \"hello from hello\\n\"\n}",
        },
        prompt:
          "Which statement about Blood tests and test dependencies is true?",
        code: null,
        options: [
          "Test files like main_tests.blood are excluded from release builds automatically, and test-only packages belong in test_deps",
          "Tests must be placed in a tests/ subdirectory or blood test will not discover them",
          "A package like verify should be listed in both deps and test_deps",
          "Inline `test \"...\" { ... }` blocks are forbidden inside library files",
        ],
        answer: 0,
        explanation:
          "Blood discovers inline tests and sibling files such as foo_tests.blood, foo_spec.blood, and tests.blood automatically. Test files get their own batch so builds skip them, and test-only packages go in test_deps (never duplicated in deps).",
        playground: null,
      },
      {
        id: "sn-cache-and-scripts",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "blood-project-layout",
          title: "Blood Project Layout",
          section: "Cache, single-file scripts, and dot paths",
        },
        learn: {
          title: "External cache and single-file scripts",
          summary:
            "Blood keeps compiled stores and downloaded packages outside your project in ~/.cache/blood (overridable with BLOOD_CACHE_DIR). For quick programs using only std, `blood run FILE.blood` runs a standalone script without a package.blood manifest.",
          bullets: [
            "Projects do not store build artifacts in a local .blood directory.",
            "Outside a package, a script without a namespace line gets the default namespace `script`.",
            "Arguments after `--` are passed to the script, and std items still use dot paths.",
          ],
          snippet: "blood run hello.blood -- first second",
        },
        prompt:
          "Where does Blood store compiled code and downloaded packages by default, and what namespace does a standalone script outside a package get if it omits a `namespace` line?",
        code: null,
        options: [
          "In ./target inside the project; default namespace is `main`",
          "In ./.blood inside the project; default namespace is `app`",
          "In /tmp/blood; default namespace is the filename stem",
          "In ~/.cache/blood (or $XDG_CACHE_HOME/blood); default namespace is `script`",
        ],
        answer: 3,
        explanation:
          "Blood stores its cache outside the project at ~/.cache/blood ($XDG_CACHE_HOME/blood when set, %LOCALAPPDATA%\\blood\\cache on Windows, or BLOOD_CACHE_DIR). A single-file script outside a package with no namespace line defaults to namespace `script`.",
        playground: null,
      },
    ],
  },
  {
    id: "language-core",
    title: "Language Core",
    description:
      "Master Blood's core syntax and type rules: mutable-by-default bindings, explicit numeric conversions, string interpolation, operator traits, control flow, methods, closures, structs, enums, Option/Result, collections, generics, derives, and refinement types.",
    difficulty: "Beginner-Intermediate",
    lessons: [
      { slug: "values-types-variables", title: "Values, Types, and Variables" },
      { slug: "operators-strings-formatting", title: "Operators, Strings, and Formatting" },
      { slug: "control-flow", title: "Control Flow" },
      { slug: "functions-methods-closures", title: "Functions, Methods, and Closures" },
      { slug: "structs-defaults-update", title: "Structs, Defaults, and Update Syntax" },
      { slug: "enums-pattern-matching", title: "Enums and Pattern Matching" },
      { slug: "option-result", title: "Option, Result, and Fallible Values" },
      { slug: "collections", title: "Collections" },
      { slug: "generics-traits", title: "Generics and Traits" },
      { slug: "derives", title: "Derives and Compile-Time Code Generation" },
      { slug: "refinement-types", title: "Refinement Types" },
    ],
    questions: [
      {
        id: "lc-let-mutable-and-conversions",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "values-types-variables",
          title: "Values, Types, and Variables",
          section: "Variables, inference, conversions, aliases, and refinements",
        },
        learn: {
          title: "Mutable-by-default let and method conversions",
          summary:
            "In Blood, `let` bindings are mutable by default and `let mut` is rejected as old syntax. There is no `as` cast and no `usize` type; lengths use `u64`, and numeric conversions use methods like `.to_u64()` and `.to_u8()`.",
          bullets: [
            "Write `let count: u64 = 0`, never `let mut count: u64 = 0`.",
            "Repeat `mut` only on parameters and at call sites: `bump(mut count)`.",
            "Use `.to_u64()`, `.to_i64()`, `.to_u8()`, `.to_f64()` instead of `as`.",
          ],
          snippet: "let count: u64 = 0\ncount += 1\nlet small: u8 = count.to_u8()",
        },
        prompt:
          "Which snippet is valid Blood syntax for declaring a mutable counter and converting it to u8?",
        code: null,
        options: [
          "let mut count: usize = 0; count += 1; let b = count as u8",
          "let mut count: u64 = 0; count += 1; let b = count.to_u8()",
          "let count: u64 = 0\ncount += 1\nlet b = count.to_u8()",
          "var count: u64 = 0; count += 1; let b = u8(count)",
        ],
        answer: 2,
        explanation:
          "Blood bindings created with `let` are mutable by default (`let mut` is rejected), there is no `usize` (lengths and indices use `u64`), and there is no `as` cast (use conversion methods like `.to_u8()`).",
        playground:
          "test \"mut and conversion\" {\n    let count: u64 = 0\n    count += 1\n    let b = count.to_u8()\n    assert b == 1\n}",
      },
      {
        id: "lc-untyped-literal-and-overflow",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "values-types-variables",
          title: "Values, Types, and Variables",
          section: "Integers, booleans, and literals",
        },
        learn: {
          title: "Literal typing and checked arithmetic",
          summary:
            "Integer literals take their type from the surrounding slot, the other operand, or a suffix like `1u8`. Without context, the compiler reports `untyped_literal`. Arithmetic is checked in every build mode and traps on overflow unless you opt into `@overflow(wrap)` or `wrapping_*`.",
          bullets: [
            "Write `let n: u64 = 5` or `let n = 5u64` so the literal has a concrete width.",
            "Character literals like `'a'` have no separate char type; they take their integer slot type.",
            "+, -, *, /, %, unary -, and shift counts trap on overflow or bad shifts in both debug and release builds.",
          ],
          snippet: "let offset = 1u8\nlet wrapped = std.i64.MAX.wrapping_add(1)",
        },
        prompt:
          "What happens if you write `let x = 42` with no annotation, no suffix, and no typed usage that constrains `x`?",
        code: "test \"literal\" {\n    let x = 42\n}",
        options: [
          "Blood silently defaults `x` to i32",
          "The checker reports `untyped_literal` because no slot or suffix fixes the integer width",
          "Blood silently defaults `x` to i64",
          "Blood infers `u64` unless the literal is negative",
        ],
        answer: 1,
        explanation:
          "Blood never silently falls back to a default integer type when nothing constrains a literal. Add a binding annotation (`let x: u64 = 42`) or a suffix (`let x = 42u64`) to avoid `untyped_literal`.",
        playground: null,
      },
      {
        id: "lc-string-interpolation-rules",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "operators-strings-formatting",
          title: "Operators, Strings, and Formatting",
          section: "Strings: interpolation, escapes, raw strings, and chars",
        },
        learn: {
          title: "Interpolation stops at non-identifier chars",
          summary:
            "Double-quoted strings interpolate `$name` and `${expr}` using `std.Show`. A bare `$name` stops at the first non-name character such as `.`, and a literal dollar sign is written `$$` (not `\\$`). There is no `+` operator on `str`.",
          bullets: [
            "\"$user.name\" interpolates `user` and appends literal `.name`; use \"${user.name}\".",
            "Write `$$` for a literal `$`; `\\$` is a syntax error.",
            "Build strings with interpolation, `push`, `push_u64`, or `std.text.join` rather than `+`.",
          ],
          snippet: "let s = \"${user.name} owes $$5\"",
        },
        prompt:
          "Given `user = User { name: \"ada\", age: 36 }` where `User` derives `Show`, what does `\"$user.name\"` evaluate to?",
        code: "@derive(Show)\nstruct User { name: str, age: u64 }\n\nlet user = User { name: \"ada\", age: 36 }\nlet out = \"$user.name\"",
        options: [
          "\"User { name: ada, age: 36 }.name\"",
          "\"ada\"",
          "A compile error because field access requires braces",
          "\"$user.name\"",
        ],
        answer: 0,
        explanation:
          "A bare `$user` stops at the dot, so Blood interpolates `user` using its derived `Show` (`User { name: ada, age: 36 }`) and then appends the literal characters `.name`. Write `\"${user.name}\"` to get `\"ada\"`.",
        playground:
          "@derive(Show)\nstruct User { name: str, age: u64 }\n\ntest \"interpolation\" {\n    let user = User { name: \"ada\", age: 36 }\n    assert \"$user.name\" == \"User { name: ada, age: 36 }.name\"\n    assert \"${user.name}\" == \"ada\"\n}",
      },
      {
        id: "lc-generics-traits-purity-discard",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "generics-traits",
          title: "Generics and Traits",
          section: "Traits and impl blocks",
        },
        learn: {
          title: "Traits are pure and static-only",
          summary:
            "Blood traits are strictly pure and statically dispatched: trait methods cannot declare `needs`, `dyn Trait` is refused as `unsupported_type`, and generic functions imply `T: Discard` unless written `<T: ?Discard>`.",
          bullets: [
            "Use a `service` and `layer` when an operation needs capabilities (`needs { S }`).",
            "Use generic bounds (`<T: Label>`), a closed `enum`, or a `service` instead of `dyn Trait`.",
            "Struct and enum headers have no implicit `Discard`; only `fn`, `impl`, and `trait` headers add it.",
          ],
          snippet: "pub fn pass<T: ?Discard>(move x: T) -> T {\n    x\n}",
        },
        prompt:
          "Which trait or generic declaration is valid in Blood?",
        code: null,
        options: [
          "pub trait Reader { fn read(x: Self) -> str needs { std.sys.Fs } }",
          "pub fn render(item: dyn Label) -> str { item.label() }",
          "impl<T> Label for T { fn label(x: T) -> str { \"item\" } }",
          "pub fn pass<T: ?Discard>(move x: T) -> T { x }",
        ],
        answer: 3,
        explanation:
          "Traits cannot declare `needs` (they are strictly pure; use a `service` instead), `dyn Trait` is unsupported (dispatch is static), and blanket impls like `impl<T> Label for T` are refused (`blanket_impl`). Writing `<T: ?Discard>` on a generic function allows both discardable and linear values.",
        playground: null,
      },
      {
        id: "lc-for-else-break-value",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "control-flow",
          title: "Control Flow",
          section: "for else and let else",
        },
        learn: {
          title: "for ... else returns a value on search",
          summary:
            "A `for` loop can produce a value when it combines `break value` with an `else` block that runs if the loop finishes without breaking. Breaking with a value and omitting `else` fails with `for_break_value_without_else`.",
          bullets: [
            "The `break` value type and the `else` block type must match.",
            "A bare `break` (yielding `()`) or `return` inside `for` does not require `else`.",
            "Use `for ... else` to write searches cleanly without a mutable found flag.",
          ],
          snippet: "for i in 0..xs.len() {\n    if xs[i] == want { break .Some(i) }\n} else {\n    .None\n}",
        },
        prompt:
          "What does `find_first([5, 7, 9], 4)` return, and what happens if the `else { .None }` block is removed?",
        code: "fn find_first(xs: [u64], want: u64) -> Option<u64> {\n    for i in 0..xs.len() {\n        if xs[i] == want { break .Some(i) }\n    } else {\n        .None\n    }\n}",
        options: [
          "Returns .None; removing `else` silently returns .None",
          "Returns .None; removing `else` is a compile error (`for_break_value_without_else`)",
          "Returns .Some(0); removing `else` returns ()",
          "Traps at runtime when 4 is not found",
        ],
        answer: 1,
        explanation:
          "Because 4 is not in `[5, 7, 9]`, the loop completes normally and evaluates the `else` block, returning `.None`. If you remove `else`, Blood rejects the function with `for_break_value_without_else`.",
        playground:
          "fn find_first(xs: [u64], want: u64) -> Option<u64> {\n    for i in 0..xs.len() {\n        if xs[i] == want { break .Some(i) }\n    } else {\n        .None\n    }\n}\n\ntest \"for else\" {\n    assert find_first([5, 7, 9], 7) == .Some(1)\n    assert find_first([5, 7, 9], 4) == .None\n}",
      },
      {
        id: "lc-stateful-loop-rules",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "control-flow",
          title: "Control Flow",
          section: "loop, while, break, and return",
        },
        learn: {
          title: "Stateful loop branches must diverge",
          summary:
            "A stateful `loop (i: u64 = 0, acc: u64 = 0) { ... }` updates its state explicitly with `continue(next_i, next_acc)` and exits with `break value` or `return`. Every branch must end in `continue`, `break`, or `return`.",
          bullets: [
            "Passing the wrong number of arguments to `continue(...)` is `loop_arity_mismatch`.",
            "Falling off the bottom of a branch with unit is `loop_fallthrough`.",
            "A stateful loop with only `continue` and no `break`/`return` is `infinite_loop_without_type`.",
          ],
          snippet: "loop (i: u64 = 0, acc: u64 = 0) {\n    if i > n { break acc } else { continue(i + 1, acc + i) }\n}",
        },
        prompt:
          "What is wrong with this stateful loop?",
        code: "fn sum_to(n: u64) -> u64 {\n    loop (i: u64 = 0, acc: u64 = 0) {\n        if i > n { break acc }\n        continue(i + 1)\n    }\n}",
        options: [
          "Stateful loops are not allowed to use `break` with a value",
          "Loop state variables cannot have explicit type annotations",
          "`continue(i + 1)` is missing the second state argument `acc`, causing `loop_arity_mismatch`",
          "The `if` branch must end with `else` before `continue` is allowed",
        ],
        answer: 2,
        explanation:
          "Every `continue(...)` in a stateful loop must pass all declared state values in order. Because the header declares two state variables (`i` and `acc`), calling `continue(i + 1)` triggers `loop_arity_mismatch`.",
        playground: null,
      },
      {
        id: "lc-methods-no-self-keyword",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "functions-methods-closures",
          title: "Functions, Methods, and Closures",
          section: "Methods, companions, and visibility",
        },
        learn: {
          title: "Methods are free functions without self",
          summary:
            "Declare methods beside the type in the same namespace using `fn Type.name(first: Type, ...)`, not inside the `struct` body. Blood has no `self` receiver keyword; the dot call automatically supplies `mut` or a borrow for the receiver.",
          bullets: [
            "`self` is reserved (used in refinement `where` clauses); give the first parameter a normal name like `p: Point` or `mut q: Queue`.",
            "Call `q.push(3)` without writing `mut` at the dot call site.",
            "Companion constructors like `Queue.new(...)` are simply functions named `Type.new` with no receiver.",
          ],
          snippet: "pub fn Point.shift(mut p: Point, dx: i64, dy: i64) {\n    p.x += dx\n    p.y += dy\n}",
        },
        prompt:
          "How do you declare and call a mutating method `shift` on `struct Point` in Blood?",
        code: null,
        options: [
          "Inside `struct Point`, write `pub fn shift(&mut self, dx: i64, dy: i64)` and call `p.shift(3, 4)`",
          "Outside the struct, write `pub fn shift(mut self: Point, dx: i64, dy: i64)` and call `p.shift(mut 3, 4)`",
          "Outside the struct, write `pub fn Point.shift(mut p: Point, dx: i64, dy: i64)` and call `Point.shift(p, 3, 4)` without mut",
          "Outside the struct, write `pub fn Point.shift(mut p: Point, dx: i64, dy: i64)` and call `p.shift(3, 4)`",
        ],
        answer: 3,
        explanation:
          "Methods are declared outside the struct body as `fn Type.method(...)` with a normal parameter name (not `self`). Dot calls like `p.shift(3, 4)` supply the receiver's `mut` borrow automatically.",
        playground:
          "@derive(Copy, Eq)\nstruct Point { x: i64, y: i64 }\n\nfn Point.shift(mut p: Point, dx: i64, dy: i64) {\n    p.x += dx\n    p.y += dy\n}\n\ntest \"method\" {\n    let p = Point { x: 1, y: 2 }\n    p.shift(3, 4)\n    assert p == Point { x: 4, y: 6 }\n}",
      },
      {
        id: "lc-capturing-closure-storage",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "functions-methods-closures",
          title: "Functions, Methods, and Closures",
          section: "Closures and function types",
        },
        learn: {
          title: "Stored fn pointers cannot capture locals",
          summary:
            "Closures use brace-and-arrow syntax `{ x => x + 1 }`. A stored function pointer type `fn(T) -> R` can hold only a function or closure with no captures, no `needs`, and no `fails`. Capturing closures must be passed directly into the call that uses them.",
          bullets: [
            "Storing `{ x => x + offset }` in a local `fn(u64) -> u64` fails with `second_class_closure` or `unsupported closure`.",
            "Pass capturing closures directly to higher-order calls like `xs.map { x => x + offset }`.",
            "For zero-argument closures, use `invoke() { body }` (trailing) or `invoke({ => body })`.",
          ],
          snippet: "let xs: Vec<u64> = [1, 2, 3]\nlet offset: u64 = 10\nlet ys = xs.map { x => x + offset }",
        },
        prompt:
          "Why does the compiler reject this snippet?",
        code: "test \"closure\" {\n    let offset: u64 = 10\n    let f: fn(u64) -> u64 = { x => x + offset }\n    assert f(5) == 15\n}",
        options: [
          "A closure that captures a local variable (`offset`) cannot be stored in a `fn(u64) -> u64` value",
          "Closures must use pipe syntax `|x| x + offset` to capture locals",
          "The return type must be annotated on every closure assigned to a local",
          "u64 is not Copy so it cannot be captured inside a closure",
        ],
        answer: 0,
        explanation:
          "In Blood, stored `fn(...)` values can only hold non-capturing functions or closures with no `needs` and no `fails`. A closure capturing `offset` is second-class and must be passed directly into the call that uses it (or refactored to take `offset` as an explicit parameter).",
        playground: null,
      },
      {
        id: "lc-struct-update-affine-move",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "structs-defaults-update",
          title: "Structs, Defaults, and Update Syntax",
          section: "Copy, move, and update syntax",
        },
        learn: {
          title: "Struct update moves non-Copy fields",
          summary:
            "Struct update syntax `Row { n: 6, ..old }` builds a new struct taking omitted fields from `old`. If `Row` derives `Copy`, `old` stays usable. If `Row` is affine (contains `str`, `Vec`, etc.), omitted non-`Copy` fields move out of `old`.",
          bullets: [
            "Copy fields like `u64` copy during `..old`; heap owners like `str` and `Vec` move.",
            "Do not read moved fields through `old` afterward; clone them first if you need both owners.",
            "A base that is only a `view` is rejected as an update base.",
          ],
          snippet: "let old = Row { next: 1, n: 4, label: \"old\", tags: [] }\nlet newer = Row { n: 6, ..old }",
        },
        prompt:
          "In the code below, `Row` has `next: u64`, `n: u64`, and `label: str` (so `Row` is not `Copy`). What happens when `let newer = Row { n: 6, ..old }` runs?",
        code: "struct Row {\n    next: u64\n    n: u64\n    label: str\n}\n\nlet old = Row { next: 1, n: 4, label: \"old\" }\nlet newer = Row { n: 6, ..old }",
        options: [
          "All fields of `old` are automatically deep-cloned into `newer`",
          "`next` is copied, `n` is set to 6, and `label` is moved from `old` into `newer`",
          "Struct update syntax only compiles on `@derive(Copy)` structs",
          "All fields copy bitwise and `old.label` remains safe to use",
        ],
        answer: 1,
        explanation:
          "Update syntax evaluates written fields and takes omitted fields from the base. Because `next` is `u64` (Copy) it copies, while `label` is `str` (affine) so it moves out of `old` into `newer`.",
        playground: null,
      },
      {
        id: "lc-enum-leading-dot-and-guards",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "enums-pattern-matching",
          title: "Enums and Pattern Matching",
          section: "Enums and variant construction",
        },
        learn: {
          title: "Use leading-dot variants in expressions",
          summary:
            "In expressions, bare `Some(x)`, `None`, `Ok(x)`, and `Err(e)` are rejected with `unbound_name`. Write the leading dot (`.Some(x)`, `.None`) when the expected type is known, or qualify the enum (`Option<u64>.None`) when it is not.",
          bullets: [
            "Single named fields like `Some { value: T }` sit at position 0, so `.Some(x)` is idiomatic.",
            "In `match`, `is`, and `let ... else` patterns, leading-dot, qualified, and bare forms all parse; prefer leading-dot.",
            "Match guards must be pure and read-only (`invalid_pattern_guard` otherwise), and range/slice patterns are not supported.",
          ],
          snippet: "let present: Option<u64> = .Some(7)\nlet empty = Option<u64>.None",
        },
        prompt:
          "Why does `let maybe: Option<u64> = Some(7)` fail to compile?",
        code: "test \"option\" {\n    let maybe: Option<u64> = Some(7)\n}",
        options: [
          "Bare `Some(7)` is rejected in expressions with `unbound_name`; write `.Some(7)` or `Option.Some(7)`",
          "`Option` is not in @prelude and must be written `std.Option.Some(7)`",
          "`Some` only accepts named field syntax `Some { value: 7 }`",
          "The literal `7` needs a `u64` suffix even with the annotation on `maybe`",
        ],
        answer: 0,
        explanation:
          "In Blood expressions, enum variants must be written with a leading dot (`.Some(7)`) when the expected type is known, or qualified (`Option.Some(7)`). Bare `Some(7)` fails with `unbound_name`.",
        playground:
          "test \"option variants\" {\n    let maybe: Option<u64> = .Some(7)\n    let other = Option.Some(7u64)\n    assert maybe == other\n}",
      },
      {
        id: "lc-default-op-vs-result",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "option-result",
          title: "Option, Result, and Fallible Values",
          section: "Propagating with ? and defaulting with ??",
        },
        learn: {
          title: "?? handles Option and failing calls, not Result",
          summary:
            "The `??` operator supplies a default for `.None` or for a failing call (dropping every failure in its `fails { ... }` row). A plain `Result<T, E>` value is data, not a failing call, so `??` refuses it.",
          bullets: [
            "On `Result<T, E>`, convert with `.ok()` first (`res.ok() ?? 0`) or use `match` / `unwrap_or`.",
            "Because `checked(n) ?? 100` masks all error types in `fails { A, B }`, use `try { ... } catch { ... }` when you need to handle specific failures.",
            "`try f()` wraps a failing call into a `Result` (or `Option` when the expected type is `Option<T>`).",
          ],
          snippet: "let n: u64 = checked(x) ?? 100\nlet v: u64 = res.ok() ?? 0",
        },
        prompt:
          "You have `let r: Result<u64, str> = .Err(\"bad\")`. What happens when you write `let n = r ?? 0`?",
        code: null,
        options: [
          "`n` becomes `0` because `??` handles Option, Result, and failing calls identically",
          "`n` becomes `0` only if `str` implements `std.Default`",
          "It propagates `.Err(\"bad\")` to the enclosing function",
          "The checker refuses it because `Result` is data, not a failing call; use `r.ok() ?? 0`, `r.unwrap_or(0)`, or `match`",
        ],
        answer: 3,
        explanation:
          "In Blood, `??` works on `Option<T>` and on calls with a `fails` row, but not directly on a plain `Result<T, E>` value. Convert the result with `.ok()` (`r.ok() ?? 0`), call `.unwrap_or(0)`, or `match` it.",
        playground: null,
      },
      {
        id: "lc-collections-vec-map-access",
        type: "code",
        difficulty: "hard",
        lesson: {
          slug: "collections",
          title: "Collections",
          section: "Map: keyed storage and order",
        },
        learn: {
          title: "Map removal order and Vec access modes",
          summary:
            "`Map<K, V>` stores entries densely in insertion order until you remove one. `remove(k)` swaps the last entry into the hole (changing order), while `shift_remove(k)` preserves remaining order at O(n) cost. Use `std.OrderedMap` when removals must always keep order.",
          bullets: [
            "On `Vec<T>` and `Map<K, V>`, `get` clones and fails `NotFound`; `get_view` returns `Option<view T>` without cloning; `get_cloned` returns `Option<T>`.",
            "`Map` and `Set` have no `std.Iter`, so iterate with `keys_view()`, `values_view()`, `items_view()`, or `for_each`.",
            "Map/Set/OrderedMap use unseeded hashing; use `std.SecureMap` for untrusted keys.",
          ],
          snippet: "counts.remove(\"red\")       // swaps last entry into hole\ncounts.shift_remove(\"red\") // preserves order in O(n)",
        },
        prompt:
          "After inserting \"red\", \"green\", \"blue\" into a `Map<str, u64>` in that order, you call `counts.remove(\"red\")`. What order do `counts.keys_view()` return?",
        code: "let counts: Map<str, u64> = Map.new()\ncounts.insert(\"red\", 2)\ncounts.insert(\"green\", 3)\ncounts.insert(\"blue\", 1)\ncounts.remove(\"red\")\nlet keys: [str] = counts.keys_view()",
        options: [
          "[\"green\", \"blue\"]",
          "[\"blue\", \"green\"]",
          "An arbitrary hash-bucket order",
          "[\"red\", \"green\", \"blue\"] because remove is lazy",
        ],
        answer: 1,
        explanation:
          "`Map.remove` moves the last entry (\"blue\") into the removed slot (\"red\"), producing `[\"blue\", \"green\"]`. Use `shift_remove` (O(n)) or `std.OrderedMap` when you need remaining entries to stay in insertion order.",
        playground:
          "test \"map remove order\" {\n    let counts: Map<str, u64> = Map.new()\n    counts.insert(\"red\", 2)\n    counts.insert(\"green\", 3)\n    counts.insert(\"blue\", 1)\n    assert counts.remove(\"red\") == .Some(2)\n    let keys: [str] = counts.keys_view()\n    assert keys[0] == \"blue\" && keys[1] == \"green\"\n}",
      },
      {
        id: "lc-derives-clone-and-copy",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "derives",
          title: "Derives and Compile-Time Code Generation",
          section: "What a derive does",
        },
        learn: {
          title: "Never derive Clone; Copy forbids heap owners",
          summary:
            "`.clone()` is built into Blood and decided structurally from a type's parts. Never write `Clone` in `@derive(...)` (`derive_attr`) and never write `impl std.Clone` (`unsupported_type`). `@derive(Copy)` requires every field to meet `std.Copy`, so `str`, `Vec`, and `Box` fail with `invalid_copy`.",
          bullets: [
            "Structural markers (`Copy`, `Discard`, `Storable`, `Portable`, `Shareable`, `Clone`) cannot be manually implemented.",
            "Traits like `Eq`, `Ord`, `Hash`, `Show`, `Default`, and `std.Json` can be derived or manually implemented.",
            "A struct containing `str` or `Vec` should omit `Copy` and use `.clone()` when two owners are needed.",
          ],
          snippet: "@derive(Eq, Show)\npub struct User {\n    pub name: str\n    pub score: u64\n}",
        },
        prompt:
          "You want `struct User { name: str, score: u64 }` to support equality, printing, and duplication. Which `@derive(...)` line compiles?",
        code: null,
        options: [
          "@derive(Copy, Clone, Eq, Show)",
          "@derive(Clone, Eq, Show)",
          "@derive(Copy, Eq, Show)",
          "@derive(Eq, Show)",
        ],
        answer: 3,
        explanation:
          "`.clone()` is built in, so `Clone` is rejected in `@derive(...)` (`derive_attr`). `Copy` is also rejected (`invalid_copy`) because `str` is a heap owner that cannot copy bitwise. Derive `Eq, Show` and call `.clone()` when you need an independent owner.",
        playground: null,
      },
      {
        id: "lc-refinement-static-vs-check",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "refinement-types",
          title: "Refinement Types",
          section: "Constructing and validating at runtime",
        },
        learn: {
          title: "Static proof, trapping T(x), and T.check(x)",
          summary:
            "A refinement type like `type Percent = u64 where self <= 100` enforces a pure, total `bool` rule. Out-of-range literals fail at compile time with `contract_violation_static`. At runtime, `Percent(n)` traps on invalid input, while `Percent.check(n)` returns `Option<Percent>`.",
          bullets: [
            "Use `T.check(n)` at untrusted boundaries so bad input becomes `.None` instead of a trap.",
            "Guards like `if n <= 100 { n } else { 100 }` prove the rule statically on that branch.",
            "Refined `str` types currently offer only the trapping form `NonEmpty(s)`, not `NonEmpty.check(s)`.",
          ],
          snippet: "pub type Percent = u64 where self <= 100\n\npub fn parse_percent(n: u64) -> Option<Percent> {\n    Percent.check(n)\n}",
        },
        prompt:
          "With `pub type Percent = u64 where self <= 100`, what happens for `Percent(101)` versus `Percent.check(n)` when `n` is a runtime `u64` equal to `101`?",
        code: "pub type Percent = u64 where self <= 100",
        options: [
          "Percent(101) is rejected at compile time with `contract_violation_static`; Percent.check(n) returns `.None` at runtime",
          "Both compile and trap at runtime when evaluated",
          "Both compile and return `.None`",
          "Percent(101) clamps to `100`; Percent.check(n) fails with `std.Overflow`",
        ],
        answer: 0,
        explanation:
          "Out-of-range literals are caught statically at compile time with `contract_violation_static`. For runtime values, the trapping constructor `Percent(n)` traps when false, whereas `Percent.check(n)` returns `Option<Percent>` (`.None` for `101`).",
        playground:
          "pub type Percent = u64 where self <= 100\n\ntest \"refinement check\" {\n    assert Percent.check(100) is .Some(_)\n    assert Percent.check(101) is .None\n}",
      },
    ],
  },
];
