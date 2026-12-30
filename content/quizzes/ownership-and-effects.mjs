/**
 * Quiz bank for Part 3 (Ownership & Memory) and Part 4 (Effects, Services & Errors).
 */
export const tracks = [
  {
    id: "ownership-memory",
    title: "Ownership & Memory",
    description:
      "Master Blood's single-owner model, mut and move conventions, origin-tracked views, the clone ladder, linear types with Box and Shared, and zero-copy byte buffers.",
    difficulty: "Intermediate",
    lessons: [
      { slug: "ownership-borrowing", title: "Ownership and borrowing" },
      { slug: "mut-move-views", title: "Mut, move, and views" },
      { slug: "clones-clone-ladder", title: "Clones and the clone ladder" },
      { slug: "linear-types-box-shared", title: "Linear types, Box, and Shared" },
      { slug: "bytes-buffers-utf8", title: "Bytes, buffers, and UTF-8" },
    ],
    questions: [
      {
        id: "om-let-and-param-defaults",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "ownership-borrowing",
          title: "Ownership and borrowing",
          section: "One owner, many readers",
        },
        learn: {
          title: "Mutable locals, borrowing parameters",
          summary:
            "In Blood, local let bindings are mutable by default and have no mut marker. Function parameters borrow for reading by default unless the signature explicitly writes mut or move.",
          bullets: [
            "let mut and let assert mut are rejected with old_syntax.",
            "mut belongs on parameter declarations, call sites, and loop headers like for x in mut v.",
            "Writing through a read parameter is rejected with cannot_mutate_immutable_borrow.",
          ],
          snippet: "let total: u64 = 0\ntotal += 5\n\npub fn add(mut c: Cart, price: u64) {\n    c.total += price\n}",
        },
        prompt:
          "Which statement accurately describes default mutability for locals and parameters in Blood?",
        code: null,
        options: [
          "Locals are mutable by default with no mut marker, and parameters read-borrow by default.",
          "Locals are immutable unless marked let mut, and parameters move by default.",
          "Both locals and parameters are mutable by default unless marked view.",
          "Locals require let mut, while parameters require mut or view annotations.",
        ],
        answer: 0,
        explanation:
          "Blood makes let bindings writable immediately and rejects let mut with old_syntax. Parameters default to read borrows; mut (exclusive borrow) and move (ownership transfer) must be written on both the parameter and the call site.",
        playground: null,
      },
      {
        id: "om-live-view-push",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "ownership-borrowing",
          title: "Ownership and borrowing",
          section: "Views and origins without lifetime syntax",
        },
        learn: {
          title: "A view ends at its last use",
          summary:
            "A place read like let w = v[0] creates a view that borrows v until w's last use. Mutating v while w is still needed later conflicts with that borrow and triggers live_view.",
          bullets: [
            "Using w before v.push(\"x\") is accepted because the loan has already ended.",
            "Fix live_view by moving the last read before the write, or cloning the needed value.",
            "A live view locks the place it points into, not unrelated sibling fields.",
          ],
          snippet: "pub fn early(mut v: Vec<str>) -> u64 {\n    let w = v[0]\n    let n = w.len()\n    v.push(\"x\")\n    n\n}",
        },
        prompt: "Why does the compiler reject this function, and what diagnostic does it report?",
        code: "pub fn late(mut v: Vec<str>) -> u64 {\n    let w = v[0]\n    v.push(\"x\")\n    w.len()\n}",
        options: [
          "live_view: w still reads v[0] after v.push(\"x\") mutates v.",
          "cannot_mutate_immutable_borrow: v needs mut at the push receiver.",
          "use_after_move: v[0] moved ownership into w before push.",
          "view_escapes: w cannot be read after a method call on a vector.",
        ],
        answer: 0,
        explanation:
          "Because w borrows v[0] and is still used at w.len(), the exclusive borrow taken by v.push(\"x\") conflicts with the live view and reports live_view. Moving w.len() before v.push(\"x\") (or cloning v[0]) ends the loan in time. Indexing a Vec<str> borrows rather than moves, and dot calls supply the receiver's mut automatically.",
        playground:
          "pub fn early(mut v: Vec<str>) -> u64 {\n    let w = v[0]\n    let n = w.len()\n    v.push(\"x\")\n    n\n}\n\ntest \"early view\" {\n    let v: Vec<str> = [\"a\", \"b\"]\n    assert early(mut v) == 1\n}",
      },
      {
        id: "om-sibling-field-mut",
        type: "code",
        difficulty: "hard",
        lesson: {
          slug: "ownership-borrowing",
          title: "Ownership and borrowing",
          section: "Shared reads, exclusive muts, and common fixes",
        },
        learn: {
          title: "Field-precise mut conflict checks",
          summary:
            "A live view locks only the place it points into, not sibling fields. Likewise, a mut call conflicts only with the places the callee actually changes.",
          bullets: [
            "Viewing g.name allows writing g.score directly.",
            "Calling advance(mut g) keeps a view of g.name alive if advance only modifies g.score.",
            "Passing the same place twice when one slot is mut triggers call_aliases or aliased_call_arguments.",
          ],
          snippet: "pub fn advance(mut g: Game) { g.score += 1 }\n\npub fn play_advance(mut g: Game) -> u64 {\n    let n = g.name\n    advance(mut g)\n    n.len()\n}",
        },
        prompt: "What happens when play_advance is compiled?",
        code: "pub struct Game { name: str, score: u64 }\n\npub fn advance(mut g: Game) { g.score += 1 }\n\npub fn play_advance(mut g: Game) -> u64 {\n    let n = g.name\n    advance(mut g)\n    n.len()\n}",
        options: [
          "It compiles because advance only modifies g.score, so the view of g.name survives.",
          "It fails with live_view because any mut call invalidates all views into g.",
          "It fails with convention_mismatch because n.len() should be called with mut n.",
          "It fails with aliased_call_arguments because g is both borrowed and mutated in one function.",
        ],
        answer: 0,
        explanation:
          "Blood tracks which places a mut callee actually writes. Because advance(mut g) only updates g.score, the view n borrowing g.name does not conflict and remains valid for n.len(). If advance modified g.name instead, the call would fail with live_view.",
        playground:
          "pub struct Game { name: str, score: u64 }\npub fn advance(mut g: Game) { g.score += 1 }\npub fn play_advance(mut g: Game) -> u64 {\n    let n = g.name\n    advance(mut g)\n    n.len()\n}\ntest \"sibling view\" {\n    let g = Game { name: \"ada\", score: 0 }\n    assert play_advance(mut g) == 3\n}",
      },
      {
        id: "om-call-site-convention",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "mut-move-views",
          title: "Mut, move, and views",
          section: "The call site repeats the callee's keyword",
        },
        learn: {
          title: "Call sites repeat mut and move",
          summary:
            "Every function parameter declares read (default), mut, or move, and callers must repeat that keyword for existing locals. Fresh values may omit move, and dot calls supply the receiver's mut or move automatically.",
          bullets: [
            "Passing a local without a required mut or move fails with convention_mismatch.",
            "Literals, constructor calls, and call results are fresh values and can omit move.",
            "A method receiver like v.push(x) or b.into_inner() never needs a keyword on the receiver.",
          ],
          snippet: "stash(mut d.tags, \"draft\")\nd.tags.push(\"draft\")\narchive(move d)",
        },
        prompt:
          "When calling a function with signature pub fn stash(mut tags: Vec<str>, move tag: str), which call is valid when tags is an existing local?",
        code: null,
        options: [
          "stash(tags, \"draft\")",
          "stash(move tags, move \"draft\")",
          "stash(mut tags, mut \"draft\")",
          "stash(mut tags, \"draft\")",
        ],
        answer: 3,
        explanation:
          "The existing local tags must repeat mut at the call site, so omitting it causes convention_mismatch. The string literal \"draft\" is a fresh expression, so it may omit move when passed to a move parameter. Writing move tags or mut \"draft\" mismatches the callee signature.",
        playground: null,
      },
      {
        id: "om-view-clone-vs-to-owned",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "mut-move-views",
          title: "Mut, move, and views",
          section: "Owning what a view shows",
        },
        learn: {
          title: ".clone() on a view vs .to_owned()",
          summary:
            "On an owning type like str or Vec<T>, .clone() duplicates heap storage. On a view T or [T] slice, .clone() only copies the borrow or slice header and keeps the loan tied to the original source.",
          bullets: [
            "Use .to_owned() on a view T to allocate an owned T.",
            "Use .to_vec() on a [T] slice to allocate an owned Vec<T>.",
            "Use .cloned() on an Option<view T> (or get_cloned(i) on a Vec) to get Option<T>.",
          ],
          snippet: "let w: view str = words[0]\nlet still_view: view str = w.clone()\nlet owned: str = still_view.to_owned()",
        },
        prompt: "What are the types and behaviors of second and owned in this snippet?",
        code: "let source = \"alpha\".concat(\",beta\")\nlet parts: Vec<view str> = source.split_views(\",\")\nlet first: view str = parts[0]\nlet second = first.clone()\nlet owned = second.to_owned()",
        options: [
          "Both second and owned are owned str values copied from source.",
          "second is a view str that still borrows source; owned is an owned str copy.",
          "second is a Vec<view str>; owned is a Vec<str>.",
          "second fails to compile because view str is not Clone.",
        ],
        answer: 1,
        explanation:
          "Calling .clone() on a view T copies only the borrow header, so second remains a view str pointing into source (zero allocation, still subject to live_view). Calling .to_owned() on a view str is what actually allocates an independent owned str.",
        playground:
          "test \"view clone vs to_owned\" {\n    let source = \"alpha\".concat(\",beta\")\n    let parts: Vec<view str> = source.split_views(\",\")\n    let first: view str = parts[0]\n    let second: view str = first.clone()\n    let owned: str = second.to_owned()\n    assert owned == \"alpha\"\n}",
      },
      {
        id: "om-derive-clone-refused",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "clones-clone-ladder",
          title: "Clones and the clone ladder",
          section: "What .clone() copies",
        },
        learn: {
          title: "std.Clone is built in, never derived",
          summary:
            "Do not write Clone in @derive(...) or write impl std.Clone. Blood computes Clone structurally: a non-linear type without interior mutability is Clone automatically when all of its fields are Clone.",
          bullets: [
            "Writing @derive(Clone) fails with derive_attr; writing impl std.Clone fails with unsupported_type.",
            "Linear types, @interior_mut types, and mut references are never Clone.",
            "Views (view T) and slices ([T]) are Clone even when T is not, because cloning copies only the reference.",
          ],
          snippet: "@derive(Copy, Eq, Show)\npub struct Span { start: u32, len: u32 }",
        },
        prompt: "What happens if you declare @derive(Copy, Clone) pub struct Span { start: u32, len: u32 }?",
        code: "@derive(Copy, Clone)\npub struct Span { start: u32, len: u32 }",
        options: [
          "It compiles and generates a bitwise Clone implementation.",
          "It compiles with a warning recommending that you remove Clone.",
          "It is rejected with derive_attr because Clone is built in and cannot be derived.",
          "It fails with invalid_copy because Copy and Clone cannot appear on the same struct.",
        ],
        answer: 2,
        explanation:
          ".clone() is built in and decided structurally from a type's fields. Naming Clone in @derive(...) is refused with derive_attr, and writing impl std.Clone is refused with unsupported_type. Note that std.Copy implies std.Clone, so @derive(Copy) alone is enough.",
        playground: null,
      },
      {
        id: "om-hidden-clones-std",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "clones-clone-ladder",
          title: "Clones and the clone ladder",
          section: "Zero-RC buffers and hidden clones",
        },
        learn: {
          title: "Spotting hidden clones in std",
          summary:
            "Several short-named standard library methods clone data on a hit or allocate new vectors of cloned items. Prefer the view or in-place counterparts on hot paths.",
          bullets: [
            "Vec.get(i), Map.get(k), and Vec.filter clone; prefer get_view, get_view_str, and retain.",
            "Map.keys/values/entries and Set.items() allocate cloned vectors; prefer keys_view, values_view, and items_view.",
            "Bytes.to_str()? already returns owned text, so adding .clone() after it is an extra copy.",
          ],
          snippet: "match rows.get_view(0) {\n    .Some(r) => r.qty,\n    .None => 0,\n}",
        },
        prompt: "Which standard library call avoids cloning elements or building a cloned copy?",
        code: null,
        options: [
          "v.get(i)",
          "v.filter(keep)",
          "m.keys_view()",
          "Vec.append_cloned(mut dst, src)",
        ],
        answer: 2,
        explanation:
          "m.keys_view() returns a borrowed [K] slice in insertion order without cloning keys. By contrast, v.get(i) clones the element on a hit, v.filter(keep) clones every kept item into a new Vec (prefer retain), and Vec.append_cloned clones every item (prefer append_move or append_copy).",
        playground: null,
      },
      {
        id: "om-linear-not-consumed",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "linear-types-box-shared",
          title: "Linear types, Box, and Shared",
          section: "Linear values are consumed exactly once",
        },
        learn: {
          title: "Linear types must be consumed once",
          summary:
            "Unlike affine types that drop automatically at scope exit, a linear struct or enum must be consumed exactly once by a move call, destructuring in its home namespace, or returning it.",
          bullets: [
            "Leaving a linear value unused (including let _ = open(1)) fails with linear_not_consumed.",
            "Linear types are never Copy or Clone; copying one fails with linear_copy.",
            "Wrapping a linear value in Box<T> does not allow dropping it; a Box<Fd> left unused is still linear_not_consumed.",
          ],
          snippet: "pub fn close(move t: Token) -> u64 {\n    let Token { id } = move t\n    id\n}",
        },
        prompt:
          "Assuming Token is a pub linear struct with constructor open(id: u64) -> Token, why does this test fail to compile?",
        code: "test \"ignore token\" {\n    let _ = open(1)\n}",
        options: [
          "unbound_name: _ is not a valid binding pattern in Blood.",
          "linear_not_consumed: discarding a linear value with let _ leaves it unconsumed.",
          "convention_mismatch: open(1) must be written as move open(1).",
          "privacy_violation: open cannot be called inside a test block.",
        ],
        answer: 1,
        explanation:
          "A linear value cannot be silently dropped by scope exit or by binding it to _. It must be consumed explicitly (for example by calling a consuming function taking move t: Token, returning it, or destructuring it inside its home package and namespace).",
        playground: null,
      },
      {
        id: "om-discard-bound-generics",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "linear-types-box-shared",
          title: "Linear types, Box, and Shared",
          section: "Discard, ?Discard, and linear vectors",
        },
        learn: {
          title: "std.Discard and <T: ?Discard>",
          summary:
            "On fn, trait, and impl headers, plain <T> carries an implicit std.Discard bound, which rejects linear types with type_argument. Writing <T: ?Discard> relaxes that bound so linear arguments are accepted, provided the body consumes or returns them.",
          bullets: [
            "Never pair ?Discard with Discard, Clone, or Copy.",
            "Failure types in fails { E } must satisfy Discard (otherwise invalid_error_type).",
            "Vec.clear, truncate, sort, and retain require Discard; linear vectors use Vec.drain_with, pop_linear, or Vec.into_empty.",
          ],
          snippet: "fn pass<T: ?Discard>(move x: T) -> T { x }",
        },
        prompt: "Which statement about generic bounds and linear types in Blood is true?",
        code: null,
        options: [
          "Plain <T> on a function accepts linear types unless you write <T: Discard>.",
          "Vec.clear() works on Vec<Token> for linear Token as long as Token has a pub field.",
          "Plain <T> on fn, trait, and impl implies Discard; use <T: ?Discard> to accept linear types.",
          "A failure type in fails { E } may be linear if the caller uses errdefer.",
        ],
        answer: 2,
        explanation:
          "Functions, traits, and impls carry an implicit Discard bound on plain <T>, so linear types require <T: ?Discard>. Vec.clear requires Discard and cannot drop linear items; use Vec.drain_with, pop_linear, or into_empty instead. Failure types in fails { E } must always satisfy Discard.",
        playground: null,
      },
      {
        id: "om-box-and-shared-roles",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "linear-types-box-shared",
          title: "Linear types, Box, and Shared",
          section: "Shared: atomic reference counting",
        },
        learn: {
          title: "Box<T> vs Shared<T>",
          summary:
            "Box<T> is an 8-byte uniquely owned handle with no reference count, used for recursion and stable one-value storage. Shared<T> is an explicit linear handle over an atomic reference count, and must be released with release, release_mutex, or release_with.",
          bullets: [
            "Shared.new_mutex(init) pairs the handle with an inline mutex; with_mutex locks, writes back, and unlocks on every exit.",
            "Call .share() to mint another owned handle and increment strong_count().",
            "Use defer Shared.release_mutex(move hits) so every structured exit releases the handle.",
          ],
          snippet: "let hits = Shared.new_mutex<u64>(0)\ndefer Shared.release_mutex(move hits)\nhits.with_mutex { mut n => n += 1 }",
        },
        prompt: "What does extra.strong_count() return, and why is Shared.release_mutex(move extra) required?",
        code: "let hits = Shared.new_mutex<u64>(0)\ndefer Shared.release_mutex(move hits)\n\nlet extra = hits.share()\nlet c = extra.strong_count()\nShared.release_mutex(move extra)",
        options: [
          "c is 1 because .share() moves ownership from hits to extra.",
          "c is 2, and Shared<Mutex<u64>> is linear so omitting release_mutex fails with linear_not_consumed.",
          "c is 2, and release_mutex is optional because atomic RC drops automatically at scope end.",
          "c is 0 because strong_count counts only borrowed handles.",
        ],
        answer: 1,
        explanation:
          "hits.share() creates a second owned handle pointing at the same atomic reference-counted block, so strong_count() is 2. Because Shared is a linear type, every handle must be explicitly released or unwrapped; leaving extra unconsumed causes linear_not_consumed.",
        playground:
          "test \"shared count\" {\n    let hits = Shared.new_mutex<u64>(0)\n    defer Shared.release_mutex(move hits)\n    let extra = hits.share()\n    assert extra.strong_count() == 2\n    Shared.release_mutex(move extra)\n    assert hits.strong_count() == 1\n}",
      },
      {
        id: "om-byte-auto-borrow",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "bytes-buffers-utf8",
          title: "Bytes, buffers, and UTF-8",
          section: "Four ways to hold bytes",
        },
        learn: {
          title: "[u8] auto-borrows from four types",
          summary:
            "A parameter typed [u8] accepts an array, a str, a Vec<u8>, or a std.bytes.Bytes directly with no .view_of() or copy. str guarantees valid UTF-8, while [u8], Vec<u8>, and Bytes do not.",
          bullets: [
            "Bytes cannot be indexed or looped over directly; read through view_of(), view_range(from, to), or byte(i).",
            "Bytes.clear() resets length to 0 while keeping capacity.",
            "Bytes.into_vec(move b) and Bytes.from_vec(move v) transfer storage without copying.",
          ],
          snippet: "fn first_byte(d: [u8]) -> u8 { d[0] }\n// accepts Bytes, Vec<u8>, str, or [u8; N]",
        },
        prompt: "Which statement about std.bytes.Bytes and [u8] is correct?",
        code: null,
        options: [
          "You must call buf.view_of() before passing a Bytes to a function expecting [u8].",
          "Bytes guarantees its contents are always valid UTF-8.",
          "Bytes supports direct indexing with buf[i] just like Vec<u8>.",
          "Arrays, str, Vec<u8>, and Bytes all auto-borrow to a [u8] parameter without copying.",
        ],
        answer: 3,
        explanation:
          "Parameters typed [u8] auto-borrow arrays, str, Vec<u8>, and std.bytes.Bytes directly. Bytes holds arbitrary unvalidated bytes and cannot be indexed or iterated directly; use view_of(), view_range(from, to), or byte(i).",
        playground: null,
      },
      {
        id: "om-utf8-boundaries",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "bytes-buffers-utf8",
          title: "Bytes, buffers, and UTF-8",
          section: "UTF-8 validation and scalar boundaries",
        },
        learn: {
          title: "Byte length vs Unicode scalar count",
          summary:
            "str.len() counts UTF-8 bytes, not characters. Slicing s[a..b] inside a multi-byte scalar traps with utf8_boundary; use is_char_boundary, floor_char_boundary, or the checked std.text.get_view(s, from, to) helper.",
          bullets: [
            "s.char_count() counts Unicode scalar values.",
            "std.text.get_view(s, from, to) returns .None instead of trapping on an invalid boundary.",
            "std.bytes.validate_utf8(d) fails with std.Malformed { at } at the first invalid byte.",
          ],
          snippet: "let s = \"a\" // 1 byte\n// 0xc3, 0xa9 is a 2-byte scalar\nassert s.len() == 1",
        },
        prompt:
          "Given bytes [0x61, 0xc3, 0xa9] validated into s: str (ASCII 'a' followed by a 2-byte scalar), what does this test observe?",
        code: "let len = s.len()\nlet count = s.char_count()\nlet mid_ok = s.is_char_boundary(2)\nlet v = std.text.get_view(s, 1, 2)",
        options: [
          "len == 2, count == 2, mid_ok == true, v is .Some(_)",
          "len == 3, count == 2, mid_ok == true, v is .None",
          "len == 3, count == 3, mid_ok == false, v traps utf8_boundary",
          "len == 3, count == 2, mid_ok == false, v is .None",
        ],
        answer: 3,
        explanation:
          "The string is 3 UTF-8 bytes long and holds 2 Unicode scalars. Byte offset 2 falls inside the 2-byte scalar (0xc3 0xa9), so is_char_boundary(2) is false. std.text.get_view returns .None instead of trapping when a range splits a scalar.",
        playground:
          "test \"utf8 boundaries\" {\n    let b = std.bytes.Bytes.with_capacity(4)\n    b.push_byte(0x61)\n    b.push_byte(0xc3)\n    b.push_byte(0xa9)\n    let s = b.to_str()?\n    assert s.len() == 3\n    assert s.char_count() == 2\n    assert !s.is_char_boundary(2)\n    assert std.text.get_view(s, 1, 2) is .None\n}",
      },
    ],
  },
  {
    id: "effects-errors",
    title: "Effects, Services & Errors",
    description:
      "Write exact needs and fails rows, wire deterministic test layers with provide, handle typed failures without implicit conversions, manage defer/errdefer and @budget, and spot common Blood diagnostics and traps.",
    difficulty: "Intermediate",
    lessons: [
      { slug: "services-needs-fails-provide", title: "Services: needs, fails, and provide" },
      { slug: "error-handling", title: "Error handling with ?, ??, catch, and try" },
      { slug: "cleanup-defer-errdefer-budgets", title: "Cleanup: defer, errdefer, and budgets" },
      { slug: "diagnostics-traps-gotchas", title: "Diagnostics, traps, and gotchas" },
    ],
    questions: [
      {
        id: "ee-signature-order",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "services-needs-fails-provide",
          title: "Services: needs, fails, and provide",
          section: "Signature order and rows",
        },
        learn: {
          title: "Signature order: return, needs, fails",
          summary:
            "Blood function signatures always put the return type first, followed by needs { ... } and then fails { ... }. The compiler verifies both rows statically at every call site.",
          bullets: [
            "Write fn f(x: T) -> U needs { S } fails { E }.",
            "Putting needs or fails before -> U is a syntax error.",
            "Multiple services or error types are comma-separated inside the braces.",
          ],
          snippet: "pub fn read_count(path: str) -> u64\n    needs { std.sys.Fs }\n    fails { std.sys.IoError, std.Malformed }",
        },
        prompt: "Which function signature uses the correct Blood order?",
        code: null,
        options: [
          "pub fn load(path: str) needs { std.sys.Fs } fails { std.sys.IoError } -> str",
          "pub fn load(path: str) -> str fails { std.sys.IoError } needs { std.sys.Fs }",
          "pub fn load(path: str) -> str needs { std.sys.Fs } fails { std.sys.IoError }",
          "pub fn load(path: str) -> Result<str, std.sys.IoError> using { std.sys.Fs }",
        ],
        answer: 2,
        explanation:
          "Blood requires the return type first, then needs { ... }, then fails { ... }. There is no using keyword, and swapping needs and fails or placing them before -> str is rejected.",
        playground: null,
      },
      {
        id: "ee-layer-in-needs",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "services-needs-fails-provide",
          title: "Services: needs, fails, and provide",
          section: "Services, layers, and std.sys.Host",
        },
        learn: {
          title: "Put services in needs, concrete layers in provide",
          summary:
            "A needs row names services (like std.sys.Fs or std.sys.Clock) or composite layers (like std.sys.Host). Naming a concrete layer such as std.sys.SystemFs or std.sys.Clock.Live in needs fails with effect_kind_mismatch.",
          bullets: [
            "Helpers declare needs { std.sys.Fs } so callers can swap layers in tests.",
            "Roots (main and test blocks) wire concrete layers with provide { std.sys.MemFs } { ... }.",
            "std.sys.Host is a roots-only, lazy composite bundle covering the standard std.sys services.",
          ],
          snippet: "pub fn read_note(path: str) -> str\n    needs { std.sys.Fs }\n    fails { std.sys.IoError, std.Malformed }",
        },
        prompt: "Why does the compiler reject this signature?",
        code: "pub fn read_note(path: str) -> str\n    needs { std.sys.SystemFs }\n    fails { std.sys.IoError, std.Malformed } {\n    std.sys.Fs.read_text(path)?\n}",
        options: [
          "service_wiring: SystemFs cannot be used without a package capability Grant.",
          "effect_kind_mismatch: SystemFs is a concrete layer, not a service; list std.sys.Fs in needs.",
          "missing_provider: SystemFs must be listed inside fails instead of needs.",
          "invalid_error_type: IoError and Malformed cannot appear in the same fails row.",
        ],
        answer: 1,
        explanation:
          "Concrete layers belong in provide { ... } at a root boundary (main or a test), never in a function's needs row. Listing std.sys.SystemFs or std.sys.Clock.Live in needs produces effect_kind_mismatch; write needs { std.sys.Fs } instead.",
        playground: null,
      },
      {
        id: "ee-provide-lexical",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "services-needs-fails-provide",
          title: "Services: needs, fails, and provide",
          section: "Provide at the root boundary",
        },
        learn: {
          title: "provide is lexical and starts fresh per block",
          summary:
            "A provide block is an expression that wires concrete layers only inside its own lexical body. Sibling provide blocks are completely isolated and create fresh state for stateful test layers like MemFs and Clock.Test.",
          bullets: [
            "Files written to std.sys.MemFs in one provide block are invisible in the next.",
            "std.sys.Clock.Fixed is stateless (always 0); std.sys.Clock.Test is stateful and driven with Clock.Test.advance(d).",
            "A helper cannot wire host services on its own without authority (service_wiring).",
          ],
          snippet: "provide { std.sys.Clock.Test } {\n    std.sys.Clock.Test.advance(std.time.nanos(5))\n    assert std.sys.Clock.now() == 5\n}",
        },
        prompt:
          "If a test writes \"/a.txt\" inside one provide { std.sys.MemFs } { ... } block and then reads \"/a.txt\" inside a second sibling provide { std.sys.MemFs } { ... } block, what happens?",
        code: null,
        options: [
          "The second block starts with a fresh empty MemFs, so \"/a.txt\" is not found.",
          "It fails to compile with ambiguous_provider because MemFs is provided twice.",
          "It reads the text written by the first block because MemFs is global per test.",
          "The second block throws a runtime trap for reusing a stateful layer.",
        ],
        answer: 0,
        explanation:
          "provide is strictly lexical, not global. Each provide block constructs fresh state for stateful test layers such as MemFs, Clock.Test, Env.Test, and Stdio.Capture, so sibling blocks never leak state into each other.",
        playground: null,
      },
      {
        id: "ee-error-types-no-from",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "error-handling",
          title: "Error handling with ?, ??, catch, and try",
          section: "Declaring failures and raising them",
        },
        learn: {
          title: "Typed failures with no implicit conversion",
          summary:
            "Failure types in fails { E } must be structs or enums that satisfy Discard; naming str is rejected with invalid_error_type. Blood has no implicit From-style conversion on ?, so changing error types requires explicit try/catch mapping.",
          bullets: [
            "Result<T, str> is allowed as a value type, but str cannot cross a fails row or ? boundary.",
            "A fail whose type is missing from fails is undeclared_failure.",
            "An unhandled failing call is unhandled_failure.",
          ],
          snippet: "@derive(Copy, Eq, Show)\npub struct TooBig { pub n: u64 }",
        },
        prompt: "Which statement about fails rows and the ? operator is true?",
        code: null,
        options: [
          "pub fn parse(s: str) -> u64 fails { str } is valid for quick prototyping.",
          "? automatically converts IoError into a domain enum if the enum defines a From trait.",
          "Error types in fails must be structs or enums satisfying Discard, and ? never converts error types.",
          "An unhandled failure inside a helper compiles and becomes a runtime trap.",
        ],
        answer: 2,
        explanation:
          "Blood requires failure types to be structs or enums satisfying Discard; str is refused with invalid_error_type. The ? operator forwards the exact error type with no implicit conversion, and unhandled failures are compile-time unhandled_failure errors.",
        playground: null,
      },
      {
        id: "ee-catch-pass-on",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "error-handling",
          title: "Error handling with ?, ??, catch, and try",
          section: "Catching specific failures",
        },
        learn: {
          title: "Narrowing fails with _ => ?",
          summary:
            "In a try/catch block, every failure the body can raise must be covered. Ending the catch arms with _ => ? re-raises any remaining unhandled failures so the enclosing function's fails row only needs those remaining types.",
          bullets: [
            "Patterns from different error types can be joined with | when they bind the same names and types.",
            "An arm for a failure the body cannot raise is unreachable_catch_arm.",
            "Catch guards (pat if cond => ...) must be pure and read-only (otherwise invalid_pattern_guard).",
          ],
          snippet: "try {\n    choose(n)?\n} catch {\n    Low { .. } => 0,\n    _ => ?,\n}",
        },
        prompt:
          "Given choose(n: u64) -> u64 fails { Low, High }, what must lenient's fails row contain and what does lenient(2) do?",
        code: "pub fn lenient(n: u64) -> u64 fails { /* ? */ } {\n    try {\n        choose(n)?\n    } catch {\n        Low { .. } => 0,\n        _ => ?,\n    }\n}",
        options: [
          "fails { High }; lenient(2) re-raises High { code: 20 }.",
          "fails { Low, High }; lenient(2) returns 0.",
          "fails { Low }; lenient(2) catches High and turns it into Low.",
          "No fails row is needed because _ => ? converts High to a trap.",
        ],
        answer: 0,
        explanation:
          "The Low { .. } => 0 arm handles Low completely, and _ => ? re-raises only the remaining failure type, High. Therefore lenient declares fails { High } and forwards High { code: 20 } when n == 2.",
        playground:
          "@derive(Copy, Eq, Show)\npub struct Low { code: u64 }\n@derive(Copy, Eq, Show)\npub struct High { code: u64 }\npub fn choose(n: u64) -> u64 fails { Low, High } {\n    if n == 1 { fail Low { code: 10 } }\n    else if n == 2 { fail High { code: 20 } }\n    else { n }\n}\npub fn lenient(n: u64) -> u64 fails { High } {\n    try { choose(n)? } catch { Low { .. } => 0, _ => ? }\n}\ntest \"lenient\" {\n    assert lenient(1) == 0\n    assert lenient(7) == 7\n}",
      },
      {
        id: "ee-postfix-catch-scope",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "error-handling",
          title: "Error handling with ?, ??, catch, and try",
          section: "Catching specific failures",
        },
        learn: {
          title: "Postfix catch wraps the whole operand",
          summary:
            "A postfix expr catch { ... } on the same line wraps the entire operand expression like a try block, including any ? inside its arguments. Likewise, ?? removes every failure an expression can raise without distinguishing them.",
          bullets: [
            "In f(g()?) catch { ... }, a failure from g()? is also caught by the catch block.",
            "Bind the argument first when you want catch to apply only to f.",
            "Avoid ?? when callers need to tell different failure types apart.",
          ],
          snippet: "let arg: u64 = checked(50) ?? 0\nlet result: u64 = checked(arg) catch { TooBig { .. } => 0 }",
        },
        prompt:
          "What subtle trap occurs in let x = outer(inner()?) catch { ErrA {} => 0, ErrB {} => 1 }?",
        code: "let x = outer(inner()?) catch {\n    ErrA {} => 0,\n    ErrB {} => 1,\n}",
        options: [
          "Postfix catch cannot be used on the same line as a function call.",
          "Postfix catch only handles the last error type listed in outer's fails row.",
          "inner()? is evaluated after the catch block finishes.",
          "Postfix catch wraps the whole operand, so it catches failures from inner()? as well as outer(...).",
        ],
        answer: 3,
        explanation:
          "Postfix catch wraps the entire preceding expression as though it were inside try { ... }. That means inner()?'s failures enter the same catch block as outer's. To handle them separately, bind let arg = inner()? (or inner() ?? ...) on its own line first.",
        playground: null,
      },
      {
        id: "ee-defer-errdefer-order",
        type: "code",
        difficulty: "medium",
        lesson: {
          slug: "cleanup-defer-errdefer-budgets",
          title: "Cleanup: defer, errdefer, and budgets",
          section: "Defer and errdefer semantics",
        },
        learn: {
          title: "LIFO defer and failure-only errdefer",
          summary:
            "defer runs on every structured exit (fallthrough, return, ?, fail, break, continue) in reverse registration order (LIFO). errdefer runs only when the scope exits through a failure (fail or ?).",
          bullets: [
            "On failure, errdefer and defer run in reverse registration order relative to each other.",
            "An errdefer action cannot fail; use a quiet helper or let _ = try cleanup().",
            "Traps (bounds checks, overflow, failed assert) skip both defer and errdefer.",
          ],
          snippet: "defer log.push(1)\ndefer log.push(2)\nerrdefer log.push(3)\nif should_fail { fail std.NotFound {} }",
        },
        prompt:
          "What are the contents of ok (when should_fail is false) and bad (when should_fail is true)?",
        code: "priv fn deferred_log(mut log: Vec<u64>, should_fail: bool) fails { std.NotFound } {\n    defer log.push(1)\n    defer log.push(2)\n    errdefer log.push(3)\n    if should_fail { fail std.NotFound {} }\n}",
        options: [
          "ok is [1, 2] and bad is [1, 2, 3].",
          "ok is [2, 1] and bad is [2, 1, 3].",
          "ok is [2, 1, 3] and bad is [3, 2, 1].",
          "ok is [2, 1] and bad is [3, 2, 1].",
        ],
        answer: 3,
        explanation:
          "Registered cleanups run last-in, first-out (LIFO). On success, errdefer is skipped so defer 2 then defer 1 push [2, 1]. On failure, errdefer 3 runs first, then defer 2, then defer 1, producing [3, 2, 1].",
        playground:
          "priv fn deferred_log(mut log: Vec<u64>, should_fail: bool) fails { std.NotFound } {\n    defer log.push(1)\n    defer log.push(2)\n    errdefer log.push(3)\n    if should_fail { fail std.NotFound {} }\n}\ntest \"defer order\" {\n    let ok: Vec<u64> = []\n    deferred_log(mut ok, false)?\n    assert ok == [2u64, 1]\n    let bad: Vec<u64> = []\n    let _ = try deferred_log(mut bad, true)\n    assert bad == [3u64, 2, 1]\n}",
      },
      {
        id: "ee-errdefer-transfer-and-rollback",
        type: "concept",
        difficulty: "medium",
        lesson: {
          slug: "cleanup-defer-errdefer-budgets",
          title: "Cleanup: defer, errdefer, and budgets",
          section: "Linear resources and ownership transfer",
        },
        learn: {
          title: "Transferring ownership out with errdefer",
          summary:
            "errdefer is ideal when a function either cleans up a resource on failure or transfers it to the caller on success, and when rolling back partial writes to a reused buffer with out.truncate(base).",
          bullets: [
            "Register errdefer Fs.close_quiet(move fd) immediately after Fs.open succeeds.",
            "On success, errdefer does not run and returning fd hands ownership to the caller.",
            "A return or early ? jumping out of a defer action is rejected with jump_out_of_defer.",
          ],
          snippet: "let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Read)?\nerrdefer std.sys.Fs.close_quiet(move fd)\n// validate fd, then return fd",
        },
        prompt:
          "Why does open_checked use errdefer std.sys.Fs.close_quiet(move fd) instead of defer std.sys.Fs.close_quiet(move fd)?",
        code: null,
        options: [
          "defer cannot call functions from std.sys.Fs.",
          "defer would close fd even on the success path when ownership is supposed to be returned to the caller.",
          "errdefer runs even on runtime traps, whereas defer does not.",
          "close_quiet fails with IoError on success paths.",
        ],
        answer: 1,
        explanation:
          "Using defer would unconditionally consume and close fd as open_checked returns. With errdefer, fd is closed only if a later check fails, leaving fd open and owned by the caller on success. Neither defer nor errdefer runs on runtime traps.",
        playground: null,
      },
      {
        id: "ee-budget-and-overflow-wrap",
        type: "concept",
        difficulty: "hard",
        lesson: {
          slug: "cleanup-defer-errdefer-budgets",
          title: "Cleanup: defer, errdefer, and budgets",
          section: "Budgets, overflow, and measuring allocations",
        },
        learn: {
          title: "@budget limits and @overflow(wrap)",
          summary:
            "@budget(max_heap_allocs: N, max_steps: N, max_buffer_copies: N) enforces resource limits on a function (trapping at runtime) or const (compile error). @overflow(wrap) makes +, -, *, unary -, and shift counts wrap/mask in that function.",
          bullets: [
            "Budgets stop inlining, so place @budget(max_heap_allocs: 0) on a private test wrapper or outer loop.",
            "Exceeding a budget traps with heap_budget_exceeded, step_budget_exceeded, or buffer_copy_budget_exceeded.",
            "Even under @overflow(wrap), / 0, signed MIN / -1, and MIN % -1 still trap.",
          ],
          snippet: "@budget(max_heap_allocs: 0)\npriv fn write_count(mut out: std.bytes.Bytes, n: u64) -> u64 {\n    out.clear()\n    out.push_u64(n)\n    out.len()\n}",
        },
        prompt: "Which operation still traps inside a function annotated with @overflow(wrap)?",
        code: null,
        options: [
          "std.u64.MAX + 1",
          "1u64 << 64",
          "x / 0 (division by zero)",
          "0u64 - 1",
        ],
        answer: 2,
        explanation:
          "@overflow(wrap) changes only +, -, *, unary -, and shift counts (masking the shift count). Division by zero, signed MIN / -1, signed MIN % -1, bounds checks, and UTF-8 checks still trap.",
        playground: null,
      },
      {
        id: "ee-failures-vs-traps",
        type: "concept",
        difficulty: "easy",
        lesson: {
          slug: "diagnostics-traps-gotchas",
          title: "Diagnostics, traps, and gotchas",
          section: "Failures, traps, and exit behavior",
        },
        learn: {
          title: "Failures vs runtime traps",
          summary:
            "Failures are typed, declared in fails { E }, propagated with ?, catchable with catch, and run defer/errdefer. Traps are uncatchable runtime stops that skip user cleanup.",
          bullets: [
            "Built binaries exit 1 on uncaught failures (printing blood failure: <Type>) and exit 101 on traps.",
            "v.get(i)? fails std.NotFound; v[i] traps bounds_check.",
            "A failed assert traps immediately without unwinding.",
          ],
          snippet: "// Failure (catchable): v.get(i)? fails NotFound\n// Trap (uncatchable): v[i] traps bounds_check",
        },
        prompt: "What is the key difference between an uncaught failure and a runtime trap in a built native Blood binary?",
        code: null,
        options: [
          "Failures are catchable, run defer/errdefer, and exit 1 when uncaught; traps are uncatchable, skip defer/errdefer, and exit 101.",
          "Failures exit 101 and skip defer; traps exit 1 and run defer.",
          "Both are catchable with try { ... } catch { _ => ... }.",
          "Traps are declared in fails { Trap }, while failures are undeclared.",
        ],
        answer: 0,
        explanation:
          "Failures are part of the type system: they are declared in fails, can be caught with catch or ??, run defer/errdefer during unwinding, and exit with status 1 if uncaught. Traps (such as bounds_check, integer_overflow, or assertion_failed) cannot be caught, skip defers, and exit 101.",
        playground: null,
      },
      {
        id: "ee-rust-syntax-gotchas",
        type: "error",
        difficulty: "medium",
        lesson: {
          slug: "diagnostics-traps-gotchas",
          title: "Diagnostics, traps, and gotchas",
          section: "Everyday syntax and call mistakes",
        },
        learn: {
          title: "Common Blood vs Rust syntax differences",
          summary:
            "Blood uses dot paths instead of ::, leading-dot variants in expressions (.Some(x), .None), string templates instead of + on str, and conversion methods (.to_u64()) instead of as.",
          bullets: [
            "Write std.u64.MAX, Vec.new<T>(), and Option.Some(x), never ::.",
            "Bare Some(x) or Ok(x) in expressions fails with unbound_name.",
            "\"a\" + \"b\" is invalid; use \"$a$b\" or s.push(t). There is no import or use keyword.",
          ],
          snippet: "let maybe: Option<u64> = .Some(1)\nlet msg = \"hello $name\"\nlet big = x.to_u64()",
        },
        prompt: "Which line is valid Blood syntax?",
        code: null,
        options: [
          "let max = std::u64::MAX",
          "let maybe: Option<u64> = Some(1)",
          "let n = count as u64",
          "let msg = \"hello $name\"",
        ],
        answer: 3,
        explanation:
          "Blood uses string templates like \"hello $name\" instead of +. Paths use dots (std.u64.MAX), expression constructors require leading-dot or qualified names (.Some(1) or Option.Some(1)), and numeric conversions use methods like count.to_u64() instead of as.",
        playground: null,
      },
      {
        id: "ee-move-index-and-recursive-match",
        type: "error",
        difficulty: "hard",
        lesson: {
          slug: "diagnostics-traps-gotchas",
          title: "Diagnostics, traps, and gotchas",
          section: "Indexing, gets, and clone traps",
        },
        learn: {
          title: "No moving from an index; Box recursive enums",
          summary:
            "Moving directly out of an indexed element (move v[i]) is refused with move_from_index. Separately, match move on an implicitly recursive enum deep-clones every extracted tail, turning repeated pops into O(N^2) work.",
          bullets: [
            "Use v[i].clone(), std.mem.replace(mut v[i], move x), std.Vec.replace, or std.Vec.take instead of move v[i].",
            "Break recursion with explicit Box<T> and extract children with .take() to move with zero copy.",
            "Remember that Map iteration uses m.for_each(...) or views; for x in m is rejected for Map.",
          ],
          snippet: "let old = std.mem.replace(mut slot, \"new\".clone())\n// Recursive enum: Neg(Box<Expr>) then inner.take()",
        },
        prompt:
          "What is the recommended fix when you need to move an owned value out of v[i] in a Vec<str>?",
        code: "pub fn take_first(mut v: Vec<str>) -> str {\n    move v[0] // move_from_index\n}",
        options: [
          "Write let s = v[0]; return s to force a move.",
          "Use std.mem.replace(mut v[0], move x), std.Vec.replace, std.Vec.take, or v[0].clone().",
          "Wrap v in Box<Vec<str>> so moving elements is allowed.",
          "Iterate with for x in v and return x.",
        ],
        answer: 1,
        explanation:
          "Direct moves from an index are forbidden with move_from_index. To extract an element from a Vec<str>, either clone it (v[0].clone()) or swap/take it using std.mem.replace, std.Vec.replace, or std.Vec.take. Simply binding let s = v[0] creates a view, not an owner.",
        playground: null,
      },
    ],
  },
];
