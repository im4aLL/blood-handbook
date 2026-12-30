`std` is the standard library that ships with the compiler. It is available in every package and in single-file scripts, with no dependency entry and no import statements. A small set of names resolve bare through `@prelude` (such as `Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, and `NotFound`), while everything else uses a qualified dot path such as `std.text.join`, `std.json.encode`, or `std.sys.Fs.read_text`.

This lesson is a working tour rather than an exhaustive reference. You will learn how to inspect exact signatures offline, then use text, numbers, bytes, collections, JSON, paths, sorting, encodings, services, time, random numbers, compression, hashing, tests, and tasks in small verified pipelines.

## Finding your way around `std`

The compiler is the manual. Three commands answer most questions without opening source files:

```bash title="Terminal"
blood guide std
blood map --sig 'std.path.*' --docs
blood show --docs std.sys.Fs.read_text
```

`blood guide std` prints a compact card of everyday signatures. `blood map --sig 'std.path.*' --docs` lists one namespace with summaries, and `blood show --docs` prints a single definition. In signatures, parameters borrow unless marked `mut` or `move`, and `needs` and `fails` list the services and failures a call can involve.

Modules live at the root of `std/` or in focused subdirectories: `text`, `num`, `bytes`, `vec`, `map`, `option`, `result`, `sort`, `enc`, `url`, `mime`, `time`, `rand`, `hash`, `ord`, `json`, `path`, `sys`, `os`, `compress`, `tasks`, and `test`. Most types are owned values with methods; services live under `std.sys`, and raw C-level calls live under `std.os`.

## Text, numbers, and bytes

`str` is UTF-8 text. Common methods include `s.len()`, `s.trim()`, `s.split(sep)`, `s.lines()`, `s.replace(from, to)`, `s.starts_with(prefix)`, `s.ends_with(suffix)`, `s.contains(needle)`, and `s.find(needle)` (which fails `NotFound`). Free functions cover the rest: `std.text.join(parts, sep)`, `std.text.show(x)`, `std.text.push_u64(mut s, n)`, and `std.text.from_utf8(bytes)`.

`std.num` parses text into numbers (`parse_u64` and `parse_i64` fail `Malformed` or `Overflow`; `parse_f64` fails `Malformed`), compares with `std.num.min`, `std.num.max`, and `std.num.clamp`, and converts with methods such as `x.to_u64()` or `n.to_f64()` rather than `as`. For deeper treatment of slicing, characters, and boundaries, see [text and Unicode](text-unicode.html).

`std.bytes.Bytes` is a growable byte buffer that auto-borrows as `[u8]`. It offers `Bytes.new()`, `Bytes.with_capacity(n)`, `push_byte`, `push_str`, `push_bytes`, `push_u64` and `push_i64` (decimal text), raw writers such as `push_u32_le`, `clear`, `slice_mut`, `to_str()` (fails `Malformed`), `into_vec()`, and `view_of()`. Free helpers include `std.bytes.of_str(s)`, `std.bytes.validate_utf8(bytes)`, `std.bytes.to_str(bytes)`, and `std.bytes.load_u32_le(bytes, at)`. See [bytes, buffers, and UTF-8](bytes-buffers-utf8.html) for ownership details.

```blood title="src/basics_tests.blood"
namespace demo

test "text, numbers, and bytes" {
    let line = " blood 0.0.27 "
    assert line.trim() == "blood 0.0.27"
    assert std.text.join("a,b,c".split(","), "-") == "a-b-c"
    assert "a b".replace(" ", "-") == "a-b"

    assert std.num.parse_u64("50")? == 50
    assert std.num.parse_i64("-7")? == -7
    assert std.num.clamp<u64>(120, 0, 100) == 100

    let buf = std.bytes.Bytes.new()
    buf.push_str("ok")
    buf.push_byte('!')
    assert buf.to_str()? == "ok!"

    let raw: Vec<u8> = std.bytes.of_str("hi")
    assert raw.len() == 2 && raw[0] == 'h'
    assert std.bytes.is_valid_utf8(raw)
}
```

## Collections, `Option`, and `Result`

`Vec<T>` grows and reuses capacity. You index with `v[i]` (which traps when out of bounds), ask with `get` (fails `NotFound`), borrow with `get_view` (returns `Option<view T>`), or clone with `get_cloned` (returns `Option<T>`). It also has `push`, `pop` (fails `NotFound`), `retain`, `sort`, `sort_by`, `sort_by_key`, `contains`, `slice`, `clear`, `len`, and `view_of`. See [collections](collections.html) for iteration and capacity patterns.

`Map<K, V>` maps keys to values: `Map.new()`, `insert(move k, move v)`, `remove` (which may swap in the last entry), `shift_remove` (keeps order), `get` (fails `NotFound` and clones on a hit), `lookup` (returns `Option<V>`), `get_view`, `get_cloned`, `contains`, `len`, `keys_view`, and `for_each`. `Set<T>` has `new`, `insert` returning `bool`, `remove`, `contains`, `len`, and `items_view`. `std.OrderedMap<K, V>` keeps insertion order even across `remove`.

:::trap Maps are not HashDoS-safe by default

`Map`, `Set`, and `OrderedMap` hash with no random seed, so chosen keys can slow lookups down. Use `std.SecureMap<K, V>` for untrusted keys; it seeds SipHash-1-3 from `std.sys.Random`.

:::

`Option<T>` is `.Some(v)` or `.None`. Use `is_some()`, `is_none()`, `??` for a fallback, `unwrap_or(move fallback)`, `map`, or `let .Some(v) = o else { ... }`. `Result<T, E>` is `.Ok(v)` or `.Err(e)`; `?` propagates the error, `is_ok()` and `is_err()` test it, `.ok()` and `.err()` turn it into an `Option`, and `try { ... } catch { ... }` handles multi-statement blocks. See [Option, Result, and fallible values](option-result.html) and [error handling](error-handling.html).

```blood title="src/collections_tests.blood"
namespace demo

test "collections and fallible values" {
    let xs: Vec<u64> = [3, 1, 2]
    xs.push(4)
    xs.sort()
    assert xs == [1, 2, 3, 4]

    let counts = Map.new<str, u64>()
    counts.insert("a", 2)
    counts.insert("b", 3)
    assert counts.len() == 2
    assert counts.contains("a")
    assert counts.get_view("a") is .Some(v) && v == 2
    assert counts.lookup("missing") is .None
    assert (counts.get("missing") ?? 0) == 0

    let tags = Set.new<str>()
    assert tags.insert("beta")
    assert !tags.insert("beta")
    assert tags.contains("beta") && tags.len() == 1

    let ordered = std.OrderedMap.new<str, u64>()
    ordered.insert("first", 1)
    ordered.insert("second", 2)
    let _ = ordered.remove("first")
    assert ordered.get_cloned("second") is .Some(v2) && v2 == 2

    let o: Option<u64> = .Some(7)
    assert o.is_some() && (o ?? 0) == 7
    let r: Result<u64, std.Malformed> = .Ok(9)
    assert r.is_ok()
}
```

## JSON, paths, sorting, and other formats

JSON uses a derive and two free functions. Annotate a struct or enum with `@derive(std.Json)` (per-field options include `@std.Json(omit_empty: true)`, and `blood guide packages` plus the derives lesson cover the rest), then call `std.json.encode(x)` to produce compact text and `std.json.decode<T>(text)` (fails `std.json.Bad`) to parse it. `std.json.encode_pretty(x)` and `std.json.format_pretty(raw)` produce indented output. Streams can use `std.json.Cursor`; see [derives and compile-time code generation](derives.html) for field attributes.

`std.path` is purely lexical and uses POSIX rules on every host. `std.path.join(base, child)` joins with `/`; `parent`, `file_name`, and `extension` return owned text and fail `NotFound` (the `*_view` twins return `Option<view str>`); `normalize` folds `.` and `..`; `relative(base, path)` computes a relative path. For raw OS path bytes, use `std.path.OsPath` and the `_os` service operations.

Sorting is in place. `v.sort()` uses `std.Ord`; `v.sort_by_key { x => key }` and `v.sort_by { a, b => ... }` are stable; `std.sort.sort_by_key(mut xs, key)` sorts a slice. Other everyday modules:

| Module | Everyday calls |
|---|---|
| `std.enc` | `hex_str(bytes)`, `hex_decode_vec(s)`, `base64_str(bytes, std.enc.Base64.Standard)`, `base64_decode_vec(s, .Standard)`, `push_percent` |
| `std.url` | `parse(s)` (fails `Malformed`) returns `Url` with `scheme`, `host`, `port`, `path`, `query`, `fragment`; `resolve(base, ref)`, `query_param`, `decode_component` |
| `std.mime` | `from_extension("html")` and `from_path("dir/logo.PNG")` return `Option<str>` |
| `std.compress` | `gzip.compress(bytes)` and `gzip.decompress(bytes, max_out)`; also `deflate` and `zstd` |
| `std.hash` | `crc32`, `fnv1a`, `xxh64`, `wyhash`, `blake3`; `std.hash.Blake3` is unaudited |
| `std.ord` | `Ordering` with `.then`, `.then_with`, `.reverse`; `std.num.by_key`; `a.cmp(b)` |

```blood title="src/formats_tests.blood"
namespace demo

@derive(std.Json, Eq)
pub struct Settings {
    pub name: str
    pub retries: u64
}

fn load(path: str) -> Settings needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed, std.json.Bad } {
    let text = std.sys.Fs.read_text(path)?
    std.json.decode<Settings>(text)?
}

test "read a JSON file, encode it, and format it" {
    provide { std.sys.MemFs } {
        std.sys.write_text("settings.json", "{\"name\":\"blood\",\"retries\":3}")?
        let cfg = load("settings.json")?
        assert cfg.name == "blood" && cfg.retries == 3
        let encoded: str = std.json.encode(cfg)
        assert std.json.decode<Settings>(encoded)? == cfg
        assert std.json.format_pretty(encoded)? == std.json.encode_pretty(cfg)
    }
}

test "paths, sort, encodings, URLs, and MIME types" {
    assert std.path.join("data", "raw/events.csv") == "data/raw/events.csv"
    assert (std.path.parent("a/b/c.blood") ?? "") == "a/b"
    assert (std.path.extension("a/b/c.blood") ?? "") == "blood"
    assert std.path.normalize("/../../a//b/./c/") == "/a/b/c"
    assert std.path.relative("/repo/", "/repo/src/main.blood/") == "src/main.blood"

    let rows: Vec<(u64, str)> = [(2, "beta"), (1, "alpha")]
    rows.sort_by_key { r => r.0 }
    assert rows[0].1 == "alpha"

    let bytes: Vec<u8> = [0xde, 0xad, 0xbe, 0xef]
    assert std.enc.hex_str(bytes) == "deadbeef"
    assert std.enc.hex_decode_vec("deadbeef")? == bytes
    let b64 = std.enc.base64_str(bytes, .Standard)
    assert std.enc.base64_decode_vec(std.bytes.of_str(b64), .Standard)? == bytes

    let u: std.url.Url = std.url.parse("HTTPS://Example.COM:8443/Path?K=V#Frag")?
    assert u.scheme == "https" && u.host == "example.com"
    assert u.port == .Some(8443) && u.path == "/Path"

    assert std.mime.from_extension("HTML") == .Some("text/html")
    assert std.mime.from_path("assets/logo.PNG") == .Some("image/png")
}
```

## Host services, time, random, tests, and tasks

Services are ordinary types under `std.sys`. Functions declare only what they need, and entry points or tests supply concrete layers:

- `std.sys.Fs` (`needs { std.sys.Fs }`, fails `std.sys.IoError`): `read_text(path)` (also fails `Malformed`), `read(path)`, `write(path, bytes)`, `write_atomic`, `exists`, `list`, `make_dir_all`, `open(path, OpenHow)`, `write_all`, `read_some`, `close(move fd)`.
- `std.sys.Env`: `var(name) -> Option<str>`, `arg(i) -> Option<str>`. `std.os.args() -> Vec<str>` needs `std.sys.Env` and starts at the first user argument, not the program name.
- `std.sys.Stdio`: `read_in(mut buf) -> u64` (`0` means EOF), `write_out(bytes)`, `eprintln(s)`. `std.os.print` and `std.os.exit` are raw `std.os.Libc` calls, not host services; a normal program returns a `u8` exit code from `main`.
- `std.sys.Process`: `std.sys.command(program)` builds a `Command`, `std.sys.arg(mut cmd, arg)` appends arguments, and `std.sys.Process.run(cmd)` returns `Output` with `status`, `stdout`, and `stderr`; it fails `std.sys.IoError` or `std.sys.Nonzero`.
- `std.sys.Clock`: `now() -> u64`, `wall() -> std.time.Timestamp`, `zone_offset(t)`, and `sleep(d)`. `std.time` builds `Duration` values with `seconds`, `millis`, and `nanos`; parses and formats RFC 3339 with `parse_rfc3339` and `format_rfc3339`; and exposes `Date`, `TimeOfDay`, `DateTime`, and `Timer`.

A `main` gets the machine layers automatically, while helpers declare narrow `needs` and tests replace them with `provide`. The common test layers are `std.sys.MemFs`, `std.sys.Clock.Test`, `std.sys.Clock.Fixed`, `std.sys.Stdio.Capture`, `std.sys.Env.Test`, `std.sys.Process.Test`, `std.sys.Random.Fixed`, and `std.sys.Fs.Empty`. See [services: needs, fails, and provide](services-needs-fails-provide.html), [main, arguments, environment, and exit codes](main-args-env-exit-codes.html), and [deterministic tests with services and MemFs](deterministic-tests-services.html).

```blood title="src/services.blood"
namespace demo

fn page_size() -> u64 needs { std.sys.Fs } {
    let text = std.sys.Fs.read_text("page_size.txt") ?? ""
    std.num.parse_u64(text.trim()) ?? 25
}

test "read the page size from a file" {
    provide { std.sys.MemFs } {
        std.sys.write_text("page_size.txt", "50\n")?
        assert page_size() == 50
    }
}

pub fn main() needs { std.sys.Env, std.sys.Stdio } fails { std.sys.IoError } {
    let args = std.os.args()
    let name = if args.len() > 0 { args[0].clone() } else { "world" }
    std.sys.Stdio.write_out("hello, $name\n")?
}

fn git_version() -> str needs { std.sys.Process } fails { std.sys.IoError, std.sys.Nonzero } {
    let cmd = std.sys.command("git")
    std.sys.arg(mut cmd, "--version")
    std.sys.Process.run(cmd)?.stdout.trim()
}
```

`std.rand.seeded(seed)` returns a reproducible `std.rand.Rng` with `next()`, `below(n)` (uniform in `0..n`), `range_u64(lo, hi)` (in `[lo, hi)`), `unit()`, and `shuffle`. For entropy-backed draws, `std.rand.below(std.rand.Bound(n))` needs `std.sys.Random`. None of these are for secrets.

```blood title="src/misc_tests.blood"
namespace demo

test "time, random, compression, and hashing" {
    assert std.time.parse_rfc3339("1970-01-01T00:00:00Z")?.ns == 0
    assert std.time.format_rfc3339(std.time.Timestamp { ns: 0 }) == "1970-01-01T00:00:00Z"
    provide { std.sys.Clock.Fixed } {
        std.time.sleep(std.time.millis(5))
    }

    let rng: std.rand.Rng = std.rand.seeded(7)
    assert rng.below(10) < 10
    let roll = rng.range_u64(1, 7)
    assert roll >= 1 && roll < 7

    let plain: Vec<u8> = std.bytes.of_str("hello hello hello")
    let gz: Vec<u8> = std.compress.gzip.compress(plain)
    let back: Vec<u8> = std.compress.gzip.decompress(gz, 1024)?
    assert std.bytes.to_str(back)? == "hello hello hello"

    assert std.hash.crc32("123456789") == 0xcbf43926u32
    let lo: u64 = 3
    let hi: u64 = 5
    assert lo.cmp(hi).reverse() is .Greater
}
```

Tests are `test "name" { ... }` blocks, inline or in sibling `*_tests.blood` files. `assert` is the everyday check; `std.test.assert_eq(label, got, want)` reports both values; `std.test.skip(reason)` skips the test. Attributes include `@tag("slow")`, `@skip("why")`, `@timeout(ms: 500)`, and `@target(os: "macos")`. A test that takes `(seed: u64)` runs seeds 0 through 7, and `(seed: u64, mut t: std.Tape)` draws generated input for shrinking. `std.r#test.TempDir` provides scoped temporary directories (`new()`, `with_prefix(p)`, `join(rel)`, `path()`, `close(move t)`, `keep(move t)`). See [unit tests, asserts, and dbg](unit-tests-asserts-dbg.html) and [property-based tests and shrinking](property-tests-shrinking.html).

Tasks live in `std.tasks`. Task code declares `needs { std.tasks.Tasks }` and provides `std.tasks.PoolTasks` in a real program or test; deterministic tests provide `std.tasks.Tasks.Deterministic`. `scope { ... }` joins every task on exit; `fork { expr }` returns a `Task<T, E>` with `join`, `join_ok`, `cancel`, and `is_finished`; `all`, `race`, and `race_ok` compose tasks; `with_timeout(d) { ... }` fails `std.tasks.Timeout`; `par_map` and `par_for` run CPU work across workers. The concurrency lessons cover [structured scopes](tasks-structured-scopes.html), [racing and timeouts](racing-cancellation-timeouts.html), and [deterministic scheduling](pools-deterministic-scheduling.html).

```blood title="src/tasks_tests.blood"
namespace demo

test "the faster replica responds first" {
    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            { std.tasks.sleep(std.time.millis(40))?; "primary" },
            { std.tasks.sleep(std.time.millis(10))?; "replica" },
        }
        assert source == "replica"
    }
}
```

:::exercise Parse a counts file, sort it, and emit JSON

In a test with `std.sys.MemFs`, write `counts.txt` with two lines (`3 alpha` and `1 beta`), read it with `std.sys.Fs.read_text`, split each line on a space, parse the number with `std.num.parse_u64`, sort rows by count, and encode a summary struct with `std.json.encode`.

:::answer Show the test

```blood title="src/report_tests.blood"
namespace demo

@derive(std.Json)
pub struct Report {
    pub total: u64
    pub names: Vec<str>
}

test "read, sort, and encode counts" {
    provide { std.sys.MemFs } {
        std.sys.write_text("counts.txt", "3 alpha\n1 beta\n")?
        let rows: Vec<(u64, str)> = []
        let total: u64 = 0
        for line in std.sys.Fs.read_text("counts.txt")?.lines() {
            let trimmed = line.trim()
            if trimmed.len() > 0 {
                let parts = trimmed.split(" ")
                let n = std.num.parse_u64(parts[0]) ?? 0
                total += n
                rows.push((n, parts[1].clone()))
            }
        }
        rows.sort_by_key { r => r.0 }
        let names: Vec<str> = [r.1.clone() for r in rows]
        let report = Report { total: total, names: names }
        let back = std.json.decode<Report>(std.json.encode(report))?
        assert back.total == 4
        assert back.names == ["beta", "alpha"]
    }
}
```

`lines()` returns owned lines, `trim()` removes the trailing newline, and `split(" ")` returns the fields. Sorting by the numeric key puts `1 beta` before `3 alpha`, the comprehension copies the names into a new `Vec<str>`, and `std.json.encode` followed by `decode` proves the struct round-trips.
:::

:::
## What comes next

You now know the shape of `std` and where to look up every signature. Keep the [standard library cheat sheet](std-cheat-sheet.html) nearby for quick lookups, then move on to [first-party packages and libraries](first-party-packages.html) for HTTP, SQL, UI, regex, and more. To see these pieces combined into a full program, try the [command-line capstone](capstone-cli.html) or the [JSON API capstone](capstone-json-api.html).
