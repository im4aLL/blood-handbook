`std` ships with the compiler and needs no imports or dependencies. `@prelude` names (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`) resolve bare; everything else uses dot paths like `std.text.join` or `std.sys.Fs.read_text`.

## Inspecting `std` offline

```bash title="Terminal"
blood guide std
blood map --sig 'std.path.*' --docs
blood show --docs std.sys.Fs.read_text
```

Parameters borrow unless marked `mut` or `move`; `needs` and `fails` declare required services and errors.

| Area | Modules |
|---|---|
| Core & data | `text`, `num`, `bytes`, `vec`, `map`, `option`, `result`, `sort`, `ord` |
| Formats | `json`, `enc`, `url`, `mime`, `compress`, `hash` |
| Runtime & tests | `path`, `sys`, `os`, `time`, `rand`, `tasks`, `test` |

## Text, numbers, and bytes

| Type / module | Key calls |
|---|---|
| `str` | `len()`, `trim()`, `split(sep)`, `lines()`, `replace(from, to)`, `starts_with(p)`, `ends_with(s)`, `contains(n)`, `find(n)` (`fails NotFound`) |
| `std.text` | `join(parts, sep)`, `show(x)`, `push_u64(mut s, n)`, `from_utf8(bytes)` |
| `std.num` | `parse_u64(s)` / `parse_i64(s)` (`fails Malformed, Overflow`), `parse_f64(s)` (`fails Malformed`), `min`, `max`, `clamp` |
| `std.bytes.Bytes` | `new()`, `with_capacity(n)`, `push_byte`, `push_str`, `push_bytes`, `push_u64`, `push_i64`, `push_u32_le`, `clear`, `slice_mut`, `to_str()` (`fails Malformed`), `into_vec()`, `view_of()` |
| `std.bytes` | `of_str(s)`, `validate_utf8(b)`, `is_valid_utf8(b)`, `to_str(b)`, `load_u32_le(b, at)` |

Use conversion methods (`x.to_u64()`, `n.to_f64()`), never `as`. See [text and Unicode](text-unicode.html) and [bytes, buffers, and UTF-8](bytes-buffers-utf8.html).

```blood title="src/basics_tests.blood"
namespace demo

test "text, numbers, and bytes" {
    assert " blood 0.0.27 ".trim() == "blood 0.0.27"
    assert std.text.join("a,b,c".split(","), "-") == "a-b-c"
    assert std.num.parse_u64("50")? == 50
    assert std.num.parse_i64("-7")? == -7
    assert std.num.clamp<u64>(120, 0, 100) == 100

    let buf = std.bytes.Bytes.new()
    buf.push_str("ok")
    buf.push_byte('!')
    assert buf.to_str()? == "ok!"

    let raw: Vec<u8> = std.bytes.of_str("hi")
    assert raw.len() == 2 && raw[0] == 'h' && std.bytes.is_valid_utf8(raw)
}
```

## Collections, `Option`, and `Result`

| Type | Key calls |
|---|---|
| `Vec<T>` | `v[i]` (traps), `get` (`fails NotFound`), `get_view` (`Option<view T>`), `get_cloned` (`Option<T>`), `push`, `pop` (`fails NotFound`), `retain`, `sort`, `sort_by`, `sort_by_key`, `contains`, `slice`, `clear`, `len`, `view_of` |
| `Map<K, V>` | `new()`, `insert(move k, move v)`, `remove` (swaps), `shift_remove` (ordered), `get` (`fails NotFound`, clones), `lookup` (`Option<V>`), `get_view`, `get_cloned`, `contains`, `len`, `keys_view`, `for_each` |
| `Set<T>` | `new()`, `insert` (`bool`), `remove`, `contains`, `len`, `items_view` |
| `std.OrderedMap<K, V>` | Keeps insertion order across `remove` |
| `Option<T>` | `.Some(v)` / `.None`, `is_some()`, `is_none()`, `??`, `unwrap_or(move f)`, `map`, `let .Some(v) = o else { ... }` |
| `Result<T, E>` | `.Ok(v)` / `.Err(e)`, `?`, `is_ok()`, `is_err()`, `.ok()`, `.err()`, `try { ... } catch { ... }` |

:::trap Maps are not HashDoS-safe by default
`Map`, `Set`, and `OrderedMap` hash unseeded. Use `std.SecureMap<K, V>` (SipHash-1-3 seeded from `std.sys.Random`) for untrusted keys.
:::

See [collections](collections.html), [Option, Result, and fallible values](option-result.html), and [error handling](error-handling.html).

```blood title="src/collections_tests.blood"
namespace demo

test "collections and fallible values" {
    let xs: Vec<u64> = [3, 1, 2]
    xs.push(4); xs.sort()
    assert xs == [1, 2, 3, 4]

    let counts = Map.new<str, u64>()
    counts.insert("a", 2); counts.insert("b", 3)
    assert counts.get_view("a") is .Some(v) && v == 2
    assert counts.lookup("missing") is .None
    assert (counts.get("missing") ?? 0) == 0

    let tags = Set.new<str>()
    assert tags.insert("beta") && !tags.insert("beta")

    let ordered = std.OrderedMap.new<str, u64>()
    ordered.insert("first", 1); ordered.insert("second", 2)
    let _ = ordered.remove("first")
    assert ordered.get_cloned("second") is .Some(v2) && v2 == 2

    assert (Option.Some(7u64) ?? 0) == 7
    let r: Result<u64, std.Malformed> = .Ok(9)
    assert r.is_ok()
}
```

## Formats, paths, and sorting

| Module | Key calls |
|---|---|
| `std.json` | `@derive(std.Json)` (e.g. `@std.Json(omit_empty: true)`); `encode(x)`, `decode<T>(text)` (`fails std.json.Bad`), `encode_pretty`, `format_pretty`, `Cursor` |
| `std.path` | POSIX lexical: `join(base, child)`, `parent`, `file_name`, `extension` (`fails NotFound`; `*_view` return `Option<view str>`), `normalize`, `relative(base, path)`, `OsPath` |
| `std.sort` | `v.sort()`, `v.sort_by_key { x => key }`, `v.sort_by { a, b => ... }`, `std.sort.sort_by_key(mut xs, key)` |
| `std.enc` | `hex_str`, `hex_decode_vec`, `base64_str(b, std.enc.Base64.Standard)`, `base64_decode_vec(s, .Standard)`, `push_percent` |
| `std.url` | `parse(s)` (`fails Malformed`) -> `Url { scheme, host, port, path, query, fragment }`; `resolve`, `query_param`, `decode_component` |
| `std.mime` | `from_extension("html")`, `from_path("dir/logo.PNG")` (`Option<str>`) |
| `std.compress` | `gzip.compress`, `gzip.decompress(b, max_out)`; also `deflate`, `zstd` |
| `std.hash` | `crc32`, `fnv1a`, `xxh64`, `wyhash`, `blake3` (`std.hash.Blake3` is unaudited) |
| `std.ord` | `Ordering` (`.then`, `.then_with`, `.reverse`), `std.num.by_key`, `a.cmp(b)` |

See [derives and compile-time code generation](derives.html) for JSON field attributes.

```blood title="src/formats_tests.blood"
namespace demo

@derive(std.Json, Eq)
pub struct Settings {
    pub name: str
    pub retries: u64
}

fn load(path: str) -> Settings needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed, std.json.Bad } {
    std.json.decode<Settings>(std.sys.Fs.read_text(path)?)?
}

test "JSON, paths, sort, encodings, URLs, MIME" {
    provide { std.sys.MemFs } {
        std.sys.write_text("settings.json", "{\"name\":\"blood\",\"retries\":3}")?
        let cfg = load("settings.json")?
        assert std.json.decode<Settings>(std.json.encode(cfg))? == cfg
        assert std.json.format_pretty(std.json.encode(cfg))? == std.json.encode_pretty(cfg)
    }

    assert std.path.join("data", "raw/events.csv") == "data/raw/events.csv"
    assert (std.path.parent("a/b/c.blood") ?? "") == "a/b"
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

    let u = std.url.parse("HTTPS://Example.COM:8443/Path?K=V#Frag")?
    assert u.scheme == "https" && u.host == "example.com" && u.port == .Some(8443)
    assert std.mime.from_extension("HTML") == .Some("text/html")
}
```

## Host services, time, random, tests, and tasks

| Service | Key calls | Test layer |
|---|---|---|
| `std.sys.Fs` | `read_text` (also `Malformed`), `read`, `write`, `write_atomic`, `exists`, `list`, `make_dir_all`, `open(path, OpenHow)`, `write_all`, `read_some`, `close(move fd)` | `std.sys.MemFs`, `Fs.Empty` |
| `std.sys.Env` | `var(name)`, `arg(i)`, `std.os.args()` (starts at first user arg) | `std.sys.Env.Test` |
| `std.sys.Stdio` | `read_in(mut buf)` (`0` = EOF), `write_out(bytes)`, `eprintln(s)` | `std.sys.Stdio.Capture` |
| `std.sys.Process` | `command(prog)`, `arg(mut cmd, a)`, `Process.run(cmd)` (`fails IoError, Nonzero`) | `std.sys.Process.Test` |
| `std.sys.Clock` | `now()`, `wall()`, `zone_offset(t)`, `sleep(d)` | `Clock.Test`, `Clock.Fixed` |
| `std.sys.Random` | `std.rand.below(std.rand.Bound(n))` | `std.sys.Random.Fixed` |
| `std.tasks.Tasks` | `scope`, `fork`, `all`, `race`, `race_ok`, `with_timeout(d)` (`fails Timeout`), `par_map`, `par_for` | `Tasks.Deterministic` |

`std.os.print` and `std.os.exit` are raw `std.os.Libc` calls; return `u8` from `main` instead. See [services: needs, fails, and provide](services-needs-fails-provide.html), [main, arguments, environment, and exit codes](main-args-env-exit-codes.html), and [deterministic tests with services and MemFs](deterministic-tests-services.html).

```blood title="src/services.blood"
namespace demo

fn page_size() -> u64 needs { std.sys.Fs } {
    std.num.parse_u64((std.sys.Fs.read_text("page_size.txt") ?? "").trim()) ?? 25
}

test "read page size" {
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
```

`std.time` provides `Duration` (`seconds`, `millis`, `nanos`), `parse_rfc3339`, `format_rfc3339`, `Date`, `TimeOfDay`, `DateTime`, and `Timer`. `std.rand.seeded(seed)` gives a non-secret `Rng` (`next`, `below`, `range_u64`, `unit`, `shuffle`).

```blood title="src/misc_tests.blood"
namespace demo

test "time, random, compression, hash, tasks" {
    assert std.time.parse_rfc3339("1970-01-01T00:00:00Z")?.ns == 0
    assert std.time.format_rfc3339(std.time.Timestamp { ns: 0 }) == "1970-01-01T00:00:00Z"
    provide { std.sys.Clock.Fixed } { std.time.sleep(std.time.millis(5)) }

    let rng = std.rand.seeded(7)
    let roll = rng.range_u64(1, 7)
    assert roll >= 1 && roll < 7

    let gz = std.compress.gzip.compress(std.bytes.of_str("hello hello hello"))
    assert std.bytes.to_str(std.compress.gzip.decompress(gz, 1024)?)? == "hello hello hello"
    assert std.hash.crc32("123456789") == 0xcbf43926u32

    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            { std.tasks.sleep(std.time.millis(40))?; "primary" },
            { std.tasks.sleep(std.time.millis(10))?; "replica" },
        }
        assert source == "replica"
    }
}
```

Tests live inline or in `*_tests.blood`: use `assert`, `std.test.assert_eq`, `std.test.skip`, attributes (`@tag("slow")`, `@skip("why")`, `@timeout(ms: 500)`, `@target(os: "macos")`), `(seed: u64)` (seeds 0..7), `(seed: u64, mut t: std.Tape)` for shrinking, and `std.r#test.TempDir` (`new`, `with_prefix`, `join`, `path`, `close`, `keep`). See [unit tests, asserts, and dbg](unit-tests-asserts-dbg.html), [property-based tests and shrinking](property-tests-shrinking.html), [structured scopes](tasks-structured-scopes.html), [racing and timeouts](racing-cancellation-timeouts.html), and [deterministic scheduling](pools-deterministic-scheduling.html).

:::exercise Parse a counts file, sort it, and emit JSON
In a test with `std.sys.MemFs`, write `counts.txt` (`3 alpha\n1 beta\n`), parse counts with `std.num.parse_u64`, sort by count, and round-trip a `Report` struct through `std.json.encode` / `decode`.

:::answer Show the test
```blood title="src/report_tests.blood"
namespace demo

@derive(std.Json)
pub struct Report { pub total: u64, pub names: Vec<str> }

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
        let back = std.json.decode<Report>(std.json.encode(Report { total, names }))?
        assert back.total == 4 && back.names == ["beta", "alpha"]
    }
}
```
:::
:::

## What comes next

Keep the [standard library cheat sheet](std-cheat-sheet.html) handy, explore [first-party packages and libraries](first-party-packages.html), or build the [command-line capstone](capstone-cli.html) or [JSON API capstone](capstone-json-api.html).
