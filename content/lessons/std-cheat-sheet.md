Everyday Blood 0.0.27 `std` signatures grouped by module. Parameters borrow unless marked `mut` or `move`; `needs` and `fails` are enforced at call sites.

## Offline lookup

| Question | Command |
|---|---|
| Everyday signature card | `blood guide std` |
| Namespace or pattern | `blood map --sig 'std.path.*' --docs` |
| Single definition + docs | `blood show --docs std.sys.Fs.read_text` |
| File's public signatures | `blood map --sig std/bytes.blood` |

`@prelude` names (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`) need no `std.` prefix. `[u8]` / `[T]` params auto-borrow arrays, `str`, `Vec`, and `Bytes`. `v[i]` traps `bounds_check`; `get` fails `NotFound`; `get_view` borrows; `get_cloned` clones.

## Text, bytes, and numbers

`str` is UTF-8 (24 bytes, up to 23 inline). `s[a..b]` returns `view str` and traps `utf8_boundary` mid-scalar; call `.to_owned()` to own it.

| `str` / `std.text` | Signature |
|---|---|
| `len()`, `is_empty()`, `byte(i)` | `-> u64`, `-> bool`, `-> u8` |
| `starts_with(p)`, `ends_with(p)`, `contains(n)` | `str -> bool` |
| `find(n)`, `find_from(n, from)`, `rfind(n)` | `-> u64 fails { NotFound }` |
| `trim()`, `trim_view()`, `trim_start()`, `trim_end()` | `-> str` (`view str` for `trim_view`) |
| `split(sep)`, `splitn(sep, n)`, `lines()` | `-> Vec<str>` |
| `split_views(sep)`, `lines_views()` | `-> Vec<view str>` |
| `replace(from, to)`, `repeat(n)`, `count(n)` | `-> str`, `-> str`, `-> u64` |
| `push(t)` | `mut s: str` (no `+` on strings) |
| `chars()`, `is_char_boundary(i)`, `floor_char_boundary(i)` | `-> Chars`, `-> bool`, `-> u64` |
| `std.text.join(parts, sep)`, `show(x)` | `-> str`, `T: Show -> str` |
| `std.text.push_u64(mut s, n)`, `push_i64(mut s, n)` | append decimal text |
| `std.text.from_utf8(v)`, `from_utf8_slice(d)` | `-> str fails { Malformed }` |
| `std.text.from_utf8_lossy(d)` | `[u8] -> str` (invalid bytes -> U+FFFD) |
| `std.text.ascii_lower_str(s)`, `eq_ignore_ascii_case(a, b)` | `-> str`, `-> bool` |
| `std.u32.MAX`, `std.i64.MIN` | numeric limits per type |

| `std.bytes` (`Bytes` auto-borrows `[u8]`) | Signature |
|---|---|
| `Bytes.new()`, `with_capacity(n)`, `zeroed(n)` | `-> Bytes` (`zeroed` sets `len == n`) |
| `len()`, `is_empty()`, `cap()`, `view_of()` | `-> u64`, `-> bool`, `-> u64`, `-> [u8]` |
| `push_byte`, `push_bytes`, `push_str`, `push_u64`, `push_i64` | `mut b: Bytes` |
| `push_u{16,24,32,64}_{le,be}(x)`, `put_u{16,32,64}_{le,be}(at, x)` | raw ints; `put_*` in `0..len()` |
| `clear()`, `resize(new_len, fill)`, `consume(count)` | `mut b: Bytes` |
| `view_range(from, to)`, `slice_mut(from, to)` | `-> [u8]` |
| `to_str()`, `into_str()`, `to_str_range(a, b)`, `to_str_ascii()` | `-> str fails { Malformed }` (`into_str` reuses storage) |
| `into_vec()`, `Bytes.from_vec(move v)` | zero-copy transfer |
| `push_hex(x, w, case)`, `push_hex_decoded(s)` | `case: std.enc.Case`; decoded fails `Malformed` |
| `validate_utf8(d)`, `is_valid_utf8(d)`, `to_str(d)`, `of_str(s)` | `fails { Malformed }`, `-> bool`, `-> str`, `-> Vec<u8>` |
| `find_byte(d, from, to, b)`, `find(d, from, to, needle)` | offset or `to` (`from <= to <= d.len()`) |
| `next_line(src, mut at)` | `-> u64` end offset (strips LF and one CR) |
| `load_u{16,32,64}_{le,be}(d, at)` | raw loads (plus signed variants) |

| `std.num` & math | Notes |
|---|---|
| `parse_u64(s)`, `parse_i64(s)`, `parse_f64(s)` | `u64`/`i64` fail `Malformed, Overflow`; `f64` fails `Malformed` |
| `min`, `max`, `clamp` | generic over `std.Ord` |
| `std.f32` / `std.f64` | `sqrt`, `abs`, `min`, `max`, `clamp`, `lerp`, `is_nan`, `is_finite`, `fma` |
| Conversions | `to_u64()`, `to_i64()`, `to_f64()`, `to_u8()`, `to_i32_sat()`, `to_u32_sat()` (never `as`) |
| Int ops | `checked_add` (`fails Overflow`), `wrapping_add`, `saturating_add`, `rotate_left`, `reverse_bits`, `swap_bytes` (unsigned) |

```blood title="src/text_tests.blood"
namespace demo

test "text, bytes, and numbers" {
    assert " blood 0.0.27 ".trim() == "blood 0.0.27"
    assert std.text.join("a,b,c".split(","), "-") == "a-b-c"
    assert "cab".find("a")? == 1
    let buf = std.bytes.Bytes.new()
    buf.push_str("ok"); buf.push_byte('!')
    assert buf.to_str()? == "ok!" && std.bytes.is_valid_utf8(buf.view_of())
    assert std.num.parse_u64("50")? == 50 && std.f64.sqrt(16.0) == 4.0
}
```

## Collections, `Option`, and `Result`

`Map` and `Set` are unseeded (use `std.SecureMap<K, V>` for untrusted keys). `Map.remove` / `Set.remove` swap; `shift_remove` and `std.OrderedMap` preserve order.

| `Vec<T>` | Signature |
|---|---|
| `new<T>()`, `with_capacity<T>(n)`, `filled<T>(n, move x)` | constructors (`[]` for empty typed `Vec`) |
| `len()`, `is_empty()`, `cap()`, `reserve(spare)` | `-> u64`, `-> bool`, `-> u64`, `mut v` |
| `push(move x)`, `pop()`, `try_push(move x)` | `pop -> T fails { NotFound }`; `try_push -> Result<(), T>` |
| `get(i)`, `get_view(i)`, `get_cloned(i)` | `T fails { NotFound }`, `Option<view T>`, `Option<T>` |
| `set(i, move x)`, `replace(i, move x)`, `take(i)` | `fails { NotFound }` |
| `insert(i, move x)`, `remove(i)`, `swap_remove(i)` | `fails { NotFound }` |
| `slice(from, to)`, `view_of()`, `slice_mut(from, to)` | `-> Vec<T>`, `-> [T]`, `-> [T]` |
| `sort()`, `sort_unstable()`, `sort_by(cmp)`, `sort_by_key(key)` | in place (`sort_by` may fail `E`) |
| `retain(keep)`, `dedup()`, `reverse()`, `clear()`, `truncate(n)` | in place |
| `contains(x)`, `index_of(x)`, `binary_search(x)`, `find_index(p)` | `index_of`/`binary_search` fail `NotFound`; `find_index -> Option<u64>` |
| `for_each(f)`, `map(f)`, `filter(keep)`, `fold(init, f)` | callbacks (`for x in v` borrows) |

| `Map`, `Set`, `OrderedMap` | Signature |
|---|---|
| `Map.new<K, V>()`, `with_capacity<K, V>(n)` | constructors |
| `insert(move k, move v)`, `remove(k)`, `shift_remove(k)` | removals return `Option<V>` |
| `get(k)`, `get_view(k)`, `get_cloned(k)`, `lookup(k)` | `V fails { NotFound }`, `Option<view V>`, `Option<V>`, `Option<V>` |
| `get_str(s)`, `get_view_str(s)`, `contains(s)` | `str` shortcuts |
| `keys_view()`, `values_view()`, `entries()`, `into_entries()` | `-> [K]`, `-> [V]`, `-> Vec<(K, V)>` |
| `keys()`, `values()`, `for_each(f)`, `for_each_mut(f)` | clones or borrows (`for_each` may fail `E`) |
| `Set.new<T>()`, `insert(move x)`, `remove(x)`, `contains(x)` | `insert`/`remove` return `bool` |
| `items_view()`, `items()`, `shift_remove(x)`, `for_each(f)` | slice, cloned `Vec`, ordered removal |
| `std.OrderedMap.new<K, V>()`, `insert`, `replace`, `remove` | preserves order; `get*`/`for_each` match `Map` |

| Fallible | Key ops |
|---|---|
| `Option<T>` | `.Some(v)`/`.None`, `??`, `unwrap_or`, `unwrap_or_else`, `map`, `filter`, `map_or`, `and_then`, `ok_or(err)`, `let .Some(v) = o else { return }` |
| `Result<T, E>` | `.Ok(v)`/`.Err(e)`, `?`, `is_ok`, `is_err`, `ok`, `err`, `map`, `map_err`, `and_then`, `unwrap_or`, `value()`/`error()` (`fails NotFound`), `catch { E { .. } => v }`, `try { .. } catch { .. }` |

```blood title="src/collections_tests.blood"
namespace demo

test "collections and fallible values" {
    let xs: Vec<u64> = [3, 1, 2]; xs.push(4); xs.sort()
    assert xs == [1, 2, 3, 4] && xs.get_view(0) is .Some(v) && v == 1

    let m = Map.new<str, u64>(); m.insert("a", 2)
    assert m.get("a")? == 2 && m.get_view("missing") is .None

    let s = Set.new<str>()
    assert s.insert("beta") && !s.insert("beta")

    let o: Option<u64> = .Some(7)
    assert o.map { move v => v * 2 } == .Some(14)
    let r: Result<u64, std.Malformed> = .Ok(9)
    assert r.is_ok() && r.err() is .None
}
```

## Formats, paths, sorting, and utilities

| Module | Everyday signatures |
|---|---|
| `std.json` | `encode<T: std.Json>(x) -> str`; `decode<T>(text) -> T fails { std.json.Bad }`; `decode_bytes<T>(b)`; `encode_pretty`; `format_pretty` |
| `std.json.Cursor` | `Cursor.new(src)`; `field(k)?`; `opt_field(k)`; `index(i)?`; `next_elem(mut c)`; `as_u64()?`; `as_str()?`; `as_str_raw()`; `decode<T>()` |
| `std.path` | `join`, `normalize`, `relative`, `parent`/`file_name`/`extension` (`fails NotFound`); `*_view` -> `Option<view str>`; `is_abs`; `resolve` (`needs Fs`); `OsPath.from_str` |
| `std.sort` | `sort_by_key(mut xs: [T], key: |T| -> K from { key } fails E) fails E`; `v.sort_by_key { x => key }` |
| `std.iter` | `range(start, end) -> std.Range`; `range_inclusive(start, end) -> std.InclusiveRange` |
| `std.enc` | `hex_str`, `hex_str_in(bs, Case)`, `hex_decode_vec` (`fails Malformed`), `base64_str(bs, Base64)`, `base64_decode_vec(s, Base64)` |
| `std.url` | `parse(s)`, `parse_bytes(raw)`, `resolve(base, ref)`, `query_param(q, k)`; `Url { scheme, userinfo, host, port, path, query, fragment }` |
| `std.mime` | `from_extension(ext)`, `from_path(path)` (`Option<str>`), `sniff(bytes) -> str` |
| `std.time` | `parse_rfc3339(s) -> Timestamp fails { Malformed }`, `format_rfc3339(t)`, `seconds`/`millis`/`nanos`, `sleep(d)`, `wall_ns()` (`needs Clock`) |
| `std.rand` | `seeded(seed) -> Rng` (`next`, `below`, `range_u64`, `unit`, `shuffle`); entropy: `below(Bound(n))` (`needs Random`, `fails Errno`) |
| `std.compress` | `gzip.compress`/`decompress(in, max_out)`; `zstd.compress`/`decompress(in, max_out)` (`fails Error`) |
| `std.hash` | `crc32(d) -> u32`; `fnv1a(d) -> u64`; `xxh64(d, seed) -> u64`; `wyhash(b, seed) -> u64` |

Enums: `std.enc.Case` (`.Lower`, `.Upper`), `std.enc.Base64` (`.Standard`, `.StandardNoPad`, `.Url`, `.UrlNoPad`), `std.enc.PercentSet` (`.Component`, `.Path`, `.Query`, `.Form`).

```blood title="src/formats_tests.blood"
namespace demo

@derive(std.Json, Eq)
pub struct Settings { pub name: str, pub retries: u64 }

test "JSON, paths, sort, encodings, URLs, time" {
    let text = "{\"name\":\"blood\",\"retries\":3}"
    let cfg = std.json.decode<Settings>(text)?
    assert std.json.decode<Settings>(std.json.encode(cfg))? == cfg
    assert std.json.format_pretty(text)? == std.json.encode_pretty(cfg)

    let c = std.json.Cursor.new("{\"name\":\"blood\",\"n\":3}")
    assert c.field("name")?.as_str()? == "blood" && c.field("n")?.as_u64()? == 3

    assert std.path.join("data", "raw/events.csv") == "data/raw/events.csv"
    assert (std.path.parent("a/b/c.blood") ?? "") == "a/b"
    assert std.path.normalize("/../../a//b/./c/") == "/a/b/c"

    let bytes: Vec<u8> = [0xde, 0xad, 0xbe, 0xef]
    assert std.enc.hex_decode_vec(std.enc.hex_str(bytes))? == bytes
    assert std.url.parse("HTTPS://Example.COM:8443/Path")?.host == "example.com"
    assert std.mime.from_extension("HTML") == .Some("text/html")
    assert std.time.parse_rfc3339("1970-01-01T00:00:00Z")?.ns == 0
}
```

## Services, arguments, and tests

`std.sys.Host` bundles Fs, Clock, Process, Net, Unix, Dns, Poll, Signals, Env, Stdio, Tty, Random, and TlsRoots (excludes `std.os.Libc` and `std.tasks.*`).

| Service / helper | Signature |
|---|---|
| `std.sys.Fs` | `read(p) -> Vec<u8>`; `read_text(p) -> str fails { IoError, Malformed }`; `write(p, b)`; `list(dir)`; `exists(p)`; `make_dir_all(p)`; `remove(p)`; `rename(a, b)`; `copy_file(a, b) -> u64` (`fails IoError`) |
| Handle I/O | `open(p, OpenHow) -> Fd`; `write_all(fd, b)`; `read_some(fd, mut into) -> u64`; `close(move fd)`; `close_quiet(move fd)` |
| `std.sys.write_text` | `write_text(path, text) needs { Fs } fails { IoError }` |
| `std.sys.Stdio` | `read_in(mut into) -> u64` (0 = EOF); `write_out(b)`; `write_err_bytes(b)`; `eprintln(s)`; `read_all_bytes(cap)`; `write_out_or_broken_pipe(b) -> bool` |
| `std.sys.Env` | `var(name) -> Option<str>`; `arg(i) -> Option<str>`; `arg_bytes(i)`; `arg0_bytes()`; `hostname()`; `vars() -> Vec<(str, str)>` |
| `std.sys.Process` | `command(prog)`; `arg(mut cmd, a)`; `Process.run(cmd) -> Output { status, stdout, stderr, timed_out, elapsed_ms }` (`fails IoError, Nonzero`) |
| `std.sys.Clock` | `now() -> u64`; `wall() -> Timestamp`; `zone_offset(t) -> i64 fails { IoError }`; `sleep(d)` |
| `std.os` | `args() -> Vec<str>`, `args_bytes()`, `env(name) fails { NotFound }` (`needs Env`); `print`/`eprint`/`exit(u8)` (`needs Libc`) |

`OpenHow` variants: `.Read`, `.WriteOnly`, `.Append`, `.Truncate`, `.CreateNew`, `.ReadWriteCreate`.

:::trap The program name is not in std.os.args()
`args[0]` is the first user argument, not `argv[0]`. Check `args.len()` first and use `std.sys.Process.self_path()` for the executable path.
:::

Test helpers: `assert`, `std.test.assert_eq`, `assert_eq_str`, `fail_msg`, `skip(reason)` (`needs Asserts`). Layers: `MemFs`, `Clock.Fixed`/`Test`, `Stdio.Capture`, `Env.Test`, `Random.Fixed`, `Fs.Empty`. `std.r#test.TempDir` is linear (`new`, `with_prefix`, `new_in`, `path`, `join`, `close`, `close_quiet`, `keep`). `std.r#test.MemFs.new()` is an owned in-memory filesystem.

```blood title="src/services_tests.blood"
namespace demo

@derive(std.Json)
pub struct Settings { pub name: str, pub retries: u64 }

test "MemFs, TempDir, and Process" {
    provide { std.sys.MemFs } {
        std.sys.write_text("settings.json", "{\"name\":\"blood\",\"retries\":3}")?
        assert std.json.decode<Settings>(std.sys.Fs.read_text("settings.json")?)?.retries == 3
    }
    provide { std.sys.Host } {
        let t = std.r#test.TempDir.with_prefix("settings")?
        defer std.r#test.TempDir.close_quiet(move t)
        std.sys.write_text(t.join("a.txt")?, "ok")?
        assert std.sys.Fs.read_text(t.join("a.txt")?)? == "ok"

        let cmd = std.sys.command("printf")
        std.sys.arg(mut cmd, "ok")
        assert std.sys.Process.run(cmd)?.stdout == "ok"
    }
}
```

:::exercise Encode a query URL and parse it back
Parse `https://example.com/search?q=blood&n=2` with `std.url.parse`, assert `host`, read `q` and `n` with `std.url.query_param`, and percent-encode `"a b"` with `std.url.encode_component`.

:::answer Show the test
```blood title="src/url_exercise_tests.blood"
namespace demo

test "build and parse a URL query" {
    let u = std.url.parse("https://example.com/search?q=blood&n=2")?
    assert u.host == "example.com" && u.path == "/search"
    let q = u.query ?? ""
    assert std.url.query_param(q, "q")? == "blood"
    assert std.num.parse_u64(std.url.query_param(q, "n")?)? == 2
    let out: str = ""
    std.url.encode_component(mut out, "a b")
    assert out == "a%20b"
}
```
:::
:::

See [standard library tour](std-tour.html), [error handling](error-handling.html), [services: needs, fails, and provide](services-needs-fails-provide.html), and the [command-line capstone](capstone-cli.html).