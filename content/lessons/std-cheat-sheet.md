This page collects the `std` signatures you reach for most days, grouped by module, with short examples and the ownership notes that change how you call them. It is a companion to `blood guide std`, not a replacement: when a signature here is not enough, run one of the offline commands below against the repository sources.

All signatures match the Blood 0.0.27 `std` sources. Parameters borrow unless they say `mut` or `move`; `needs` and `fails` rows are part of the signature and cannot be omitted at the call site.

## How to read these signatures

| Question | Command |
|---|---|
| Everyday signature card | `blood guide std` |
| One namespace or pattern | `blood map --sig 'std.path.*' --docs` |
| One definition, with docs | `blood show --docs std.sys.Fs.read_text` |
| A file's public signatures | `blood map --sig std/bytes.blood` |

A dot-call such as `s.trim()` and `v.push(x)` is listed with its method name. Free functions keep their full path (`std.text.join`, `std.json.encode`). Prelude names (`Vec`, `Box`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Eq`, `Copy`) need no `std.` prefix. Parameters typed `[u8]` or `[T]` accept arrays, `str`, `Vec`, and `Bytes` by auto-borrow without `.view_of()`. Indexing `v[i]` borrows and traps `bounds_check`; `v.get(i)` clones or fails `NotFound`; `v.get_view(i)` borrows; `v.get_cloned(i)` clones.

## Text, bytes, and numbers

`str` is UTF-8 and owns its bytes (24 bytes, up to 23 inline). Slicing `s[a..b]` returns a `view str` and traps `utf8_boundary` if the offsets split a scalar. A view becomes an owned `str` with `.to_owned()`.

| `str` / `std.text` | Signature |
|---|---|
| `s.len()`, `s.is_empty()`, `s.byte(i)` | `-> u64`, `-> bool`, `-> u8` |
| `s.starts_with(p)`, `s.ends_with(p)`, `s.contains(n)` | `str -> bool` |
| `s.find(n)`, `s.find_from(n, from)`, `s.rfind(n)` | `-> u64 fails { NotFound }` |
| `s.trim()`, `s.trim_view()`, `s.trim_start()`, `s.trim_end()` | `-> str` (owned) and `-> view str` for `trim_view` |
| `s.split(sep)`, `s.splitn(sep, n)`, `s.lines()` | `-> Vec<str>` |
| `s.split_views(sep)`, `s.lines_views()` | `-> Vec<view str>` |
| `s.replace(from, to)`, `s.repeat(n)`, `s.count(n)` | `-> str`, `-> str`, `-> u64` |
| `s.push(t)` | `mut s: str`, `push(str)` (no `+` on strings) |
| `s.chars()` | `-> std.text.Chars`; `for c in s.chars() { }` |
| `s.is_char_boundary(i)`, `s.floor_char_boundary(i)` | `-> bool`, `-> u64` |
| `std.text.join(parts, sep)` | `Vec<str>, str -> str` |
| `std.text.show(x)` | `T: Show -> str` |
| `std.text.push_u64(mut s, n)`, `push_i64(mut s, n)` | append decimal text |
| `std.text.from_utf8(v)`, `from_utf8_slice(d)` | `-> str fails { Malformed }` |
| `std.text.from_utf8_lossy(d)` | `[u8] -> str` (invalid bytes become U+FFFD) |
| `std.text.ascii_lower_str(s)`, `eq_ignore_ascii_case(a, b)` | `-> str`, `-> bool` |
| `std.u32.MAX`, `std.i64.MIN` | numeric limits live on `std.u32`, `std.i64`, and friends |

`std.bytes.Bytes` is the growable byte buffer for hot loops. It auto-borrows as `[u8]`; `Bytes.from_vec(move v)` and `b.into_vec()` transfer storage with zero copies. `b.to_str()` validates and copies; `b.into_str()` validates and reuses storage. Both fail `std.Malformed { at }`.

| `std.bytes` | Signature |
|---|---|
| `Bytes.new()`, `Bytes.with_capacity(n)`, `Bytes.zeroed(n)` | `-> Bytes`; `zeroed` sets `len == n` |
| `b.len()`, `b.is_empty()`, `b.cap()`, `b.view_of()` | `-> u64`, `-> bool`, `-> u64`, `-> [u8]` |
| `b.push_byte(x)`, `b.push_bytes(d)`, `b.push_str(s)`, `b.push_u64(x)`, `b.push_i64(x)` | `mut b: Bytes` |
| `b.push_u{16,24,32,64}_{le,be}(x)`, `b.put_u{16,32,64}_{le,be}(at, x)` | raw bytes; `put_*` writes within `0..len()` |
| `b.clear()`, `b.resize(new_len, fill)`, `b.consume(count)` | `mut b: Bytes`; `consume` drops a prefix |
| `b.view_range(from, to)`, `b.slice_mut(from, to)` | `-> [u8]`; `slice_mut` is writable |
| `b.to_str()`, `b.to_str_range(from, to)`, `b.to_str_ascii()` | `-> str fails { Malformed }` |
| `b.into_vec()`, `Bytes.from_vec(move v)` | `-> Vec<u8>`, `-> Bytes` |
| `b.push_hex(x, width, case)`, `b.push_hex_decoded(s)` | `case: std.enc.Case`; decoded fails `Malformed` |
| `std.bytes.validate_utf8(d)`, `is_valid_utf8(d)` | `fails { Malformed }`, `-> bool` |
| `std.bytes.to_str(d)`, `std.text.from_utf8_slice(d)` | `-> str fails { Malformed }` |
| `std.bytes.of_str(s)` | `-> Vec<u8>` |
| `std.bytes.find_byte(d, from, to, b)`, `find(d, from, to, needle)` | return absolute offset or `to`; `from <= to <= d.len()` |
| `std.bytes.next_line(src, mut at)` | `-> u64` end offset; strips LF and one CR |
| `std.bytes.load_u16_le(d, at)`, `load_u32_le(d, at)`, `load_u64_le(d, at)` | little-endian loads, plus `_be` and signed variants |

Numbers and math: `std.num.parse_u64(s)` and `parse_i64(s)` fail `std.Malformed` or `std.Overflow`; `parse_f64(s)` fails `std.Malformed`. `std.num.min`, `max`, and `clamp` are generic over `std.Ord`. Float math methods live on `std.f32` and `std.f64` (`sqrt`, `abs`, `min`, `max`, `clamp`, `lerp`, `is_nan`, `is_finite`, `fma`). Integer conversions are methods, never `as`: `x.to_u64()`, `x.to_i64()`, `x.to_f64()`, `x.to_u8()`, with `to_i32_sat()` and `to_u32_sat()` on floats. Checked arithmetic fails `std.Overflow` (`checked_add`), wrapping (`wrapping_add`) and saturating (`saturating_add`) families exist, `x.rotate_left(n)` and `x.reverse_bits()` work on signed and unsigned fixed-width integers, and `x.swap_bytes()` works on unsigned ones.

```blood title="src/text_tests.blood"
namespace demo

test "text, bytes, and numbers" {
    let line = " blood 0.0.27 "
    assert line.trim() == "blood 0.0.27"
    assert std.text.join("a,b,c".split(","), "-") == "a-b-c"
    assert "a b".replace(" ", "-") == "a-b"
    assert "cab".find("a")? == 1

    let buf = std.bytes.Bytes.new()
    buf.push_str("ok")
    buf.push_byte('!')
    assert buf.to_str()? == "ok!"
    assert std.bytes.is_valid_utf8(buf.view_of())

    assert std.num.parse_u64("50")? == 50
    assert std.num.parse_i64("-7")? == -7
    assert std.num.clamp<u64>(120, 0, 100) == 100
    assert std.f64.sqrt(16.0) == 4.0
}
```

## Collections, Option, and Result

`Vec<T>` grows and reuses capacity. `Map` and `Set` hash without a random seed, so use `std.SecureMap<K, V>` when keys come from untrusted input. `Map.remove` moves the last entry into the hole; `Map.shift_remove` preserves order. `Set.remove` swaps; `Set.shift_remove` preserves order. `std.OrderedMap` preserves order across `remove`.

| `Vec<T>` | Signature |
|---|---|
| `Vec.new<T>()`, `Vec.with_capacity<T>(n)`, `Vec.filled<T>(n, move x)` | constructors; `[]` builds an empty typed `Vec` |
| `v.len()`, `v.is_empty()`, `v.cap()`, `v.reserve(spare)` | `-> u64`, `-> bool`, `-> u64`, `mut v` |
| `v.push(move x)`, `v.pop()`, `v.try_push(move x)` | push; `pop() -> T fails { NotFound }`; `try_push -> Result<(), T>` |
| `v.get(i)`, `v.get_view(i)`, `v.get_cloned(i)` | `T fails { NotFound }`, `Option<view T>`, `Option<T>` |
| `v.set(i, move x)`, `v.replace(i, move x)`, `v.take(i)` | fail `NotFound`; `replace` returns the old value |
| `v.insert(i, move x)`, `v.remove(i)`, `v.swap_remove(i)` | fail `NotFound` when `i` is out of range |
| `v.slice(from, to)`, `v.view_of()`, `v.slice_mut(from, to)` | `-> Vec<T>`, `-> [T]`, `-> [T]` |
| `v.sort()`, `v.sort_unstable()`, `v.sort_by(cmp)`, `v.sort_by_key(key)` | sort in place; `sort_by` may fail `E` |
| `v.retain(keep)`, `v.dedup()`, `v.reverse()`, `v.clear()`, `v.truncate(len)` | in place |
| `v.contains(x)`, `v.index_of(x)`, `v.binary_search(x)` | `-> bool`; `index_of` and `binary_search` fail `NotFound` |
| `v.for_each(f)`, `v.map(f)`, `v.filter(keep)`, `v.fold(init, f)` | callbacks; `for x in v` borrows |
| `v.find_index(pred)` | `(T) -> bool` -> `Option<u64>` |

| `Map`, `Set`, `OrderedMap` | Signature |
|---|---|
| `Map.new<K, V>()`, `Map.with_capacity<K, V>(n)` | constructors |
| `m.insert(move k, move v)`, `m.remove(k)`, `m.shift_remove(k)` | `mut m`; removals return `Option<V>` |
| `m.get(k)`, `m.get_view(k)`, `m.get_cloned(k)`, `m.lookup(k)` | `V fails { NotFound }`, `Option<view V>`, `Option<V>`, `Option<V>` |
| `m.get_str(s)`, `m.get_view_str(s)`, `m.contains(s)` | `str`-keyed shortcuts |
| `m.len()`, `m.is_empty()`, `m.clear()`, `m.contains(k)` | `-> u64`, `-> bool`, `mut`, `-> bool` |
| `m.keys_view()`, `m.values_view()`, `m.entries()`, `m.into_entries()` | `-> [K]`, `-> [V]`, `-> Vec<(K, V)>` |
| `m.keys()`, `m.values()`, `m.for_each(f)`, `m.for_each_mut(f)` | clones, or borrows; `for_each` may fail `E` |
| `Set.new<T>()`, `s.insert(move x)`, `s.remove(x)`, `s.contains(x)` | `insert` and `remove` return `bool` |
| `s.items_view()`, `s.items()`, `s.shift_remove(x)`, `s.for_each(f)` | borrowed slice, cloned `Vec`, ordered removal |
| `std.OrderedMap.new<K, V>()`, `m.insert`, `m.replace`, `m.remove` | `replace` and `remove` return `Option<V>` |
| `m.get`, `m.get_view`, `m.get_cloned`, `m.for_each` | same shapes as `Map`; order is preserved |

`Option<T>` is `.Some(v)` or `.None`. `o ?? fallback` is the shortest default; `unwrap_or(move fallback)` and `unwrap_or_else(f)` consume the option. `o.map(f)`, `o.filter(keep)`, `o.map_or(default, f)`, and `o.and_then(f)` chain without naming a `match`. `o.ok_or(error)` turns `Option` into `Result`. `let .Some(v) = o else { return }` unwraps locally.

`Result<T, E>` is `.Ok(v)` or `.Err(e)`. `?` propagates the error; `r.is_ok()` and `r.is_err()` test it; `r.ok()` and `r.err()` become `Option`; `r.map(f)`, `r.map_err(f)`, `r.and_then(f)`, `r.unwrap_or(fallback)`, and `r.unwrap_or_else(f)` transform or default it. `r.value()` and `r.error()` fail `NotFound` when the wrong variant is present. Use `f() catch { E { .. } => v }` for a single call and `try { .. } catch { .. }` for a block.

```blood title="src/collections_tests.blood"
namespace demo

test "collections and fallible values" {
    let xs: Vec<u64> = [3, 1, 2]
    xs.push(4)
    xs.sort()
    assert xs == [1, 2, 3, 4]
    assert xs.get_view(0) is .Some(v) && v == 1

    let counts = Map.new<str, u64>()
    counts.insert("a", 2)
    counts.insert("b", 3)
    assert counts.len() == 2
    assert counts.get("a")? == 2
    assert counts.get_view("missing") is .None

    let tags = Set.new<str>()
    assert tags.insert("beta")
    assert !tags.insert("beta")
    assert tags.items_view().len() == 1

    let ordered = std.OrderedMap.new<str, u64>()
    ordered.insert("first", 1)
    ordered.insert("second", 2)
    assert (ordered.remove("first") ?? 0) == 1
    assert ordered.get_cloned("second") is .Some(v) && v == 2

    let o: Option<u64> = .Some(7)
    assert o.is_some()
    let mapped = o.map { move v => v * 2 }
    assert mapped == .Some(14)
    let fallback: Option<u64> = .Some(7)
    assert (fallback ?? 0) == 7

    let r: Result<u64, std.Malformed> = .Ok(9)
    assert r.is_ok() && r.err() is .None
}
```

## Formats, paths, sorting, and utilities

JSON is driven by `@derive(std.Json)`. `std.json.encode(x)` emits compact text and `decode<T>(text)` parses it, failing `std.json.Bad` with `offset()`, `path()`, and `format()` helpers. `encode_pretty` and `format_pretty` produce indented output. For streaming or partial reads, `std.json.Cursor.new(src)` walks without allocating a DOM: `.field(key)?`, `.opt_field(key)`, `.index(i)?`, `.next_elem()`, `.as_u64()?`, `.as_str()?`, `.as_str_raw()` (zero-copy), and `.decode<T>()`.

| Module | Everyday signatures |
|---|---|
| `std.json` | `encode<T: std.Json>(x: T) -> str`; `decode<T: std.Json>(text: str) -> T fails { std.json.Bad }`; `decode_bytes<T>(bytes: [u8]) -> T fails { Bad }`; `encode_pretty<T>(x) -> str`; `format_pretty(raw: str) -> str fails { Bad }` |
| `std.json.Cursor` | `Cursor.new(src: [u8]) -> Cursor`; `c.field(key: str) -> Cursor fails { Bad }`; `c.as_u64() -> u64 fails { Bad }`; `c.as_str() -> str fails { Bad }`; `c.as_str_raw() -> [u8] fails { Bad }`; `c.next_elem(mut c) -> Option<Cursor> fails { Bad }` |
| `std.path` | `join(base, child) -> str`; `normalize(p) -> str`; `relative(base, path) -> str`; `parent(p) -> str fails { NotFound }`; `file_name(p) -> str fails { NotFound }`; `extension(p) -> str fails { NotFound }` |
| `std.path` views | `file_name_view(p) -> Option<view str>`; `parent_view(p) -> Option<view str>`; `extension_view(p) -> Option<view str>`; `is_abs(p) -> bool` |
| `std.path` services | `resolve(p) -> str needs { std.sys.Fs } fails { std.sys.IoError }`; `OsPath.from_str(s) -> OsPath` for raw OS path bytes |
| `std.sort` | `std.sort.sort_by_key<T, K: std.Ord>(mut xs: [T], key: |T| -> K from { key } fails E) fails E`; also `v.sort_by_key { x => key }` |
| `std.iter` | `std.iter.range(start: u64, end: u64) -> std.Range`; `std.iter.range_inclusive(start, end) -> std.InclusiveRange`; comprehensions and `for` loops cover the rest |
| `std.enc` | `hex_str(bs: [u8]) -> str`; `hex_str_in(bs, case) -> str`; `hex_decode_vec(s: str) -> Vec<u8> fails { Malformed }`; `base64_str(bs, alphabet) -> str`; `base64_decode_vec(s: [u8], alphabet) -> Vec<u8> fails { Malformed }` |
| `std.url` | `parse(s) -> Url fails { Malformed }`; `parse_bytes(raw) -> Url fails { Malformed }`; `resolve(base, reference) -> Url fails { Malformed }`; `query_param(query, key) -> str fails { NotFound, Malformed }` |
| `std.mime` | `from_extension(ext: str) -> Option<str>`; `from_path(path: str) -> Option<str>`; `sniff(bytes: [u8]) -> str` |
| `std.time` | `parse_rfc3339(s) -> Timestamp fails { Malformed }`; `format_rfc3339(t) -> str`; `seconds(n)`, `millis(n)`, `nanos(n)` build `Duration`; `sleep(d) needs { std.sys.Clock }`; `wall_ns() -> i64 needs { std.sys.Clock }` |
| `std.rand` | `std.rand.seeded(seed: u64) -> Rng`; `rng.next(mut r) -> u64`; `rng.below(mut r, n: u64) -> u64 requires n > 0`; `rng.range_u64(mut r, lo, hi) -> u64`; `rng.unit(mut r) -> f64`; `rng.shuffle(mut r, mut xs: [T])` |
| `std.compress` | `std.compress.gzip.compress(input: [u8]) -> Vec<u8>`; `std.compress.gzip.decompress(input: [u8], max_out: u64) -> Vec<u8> fails { Error }`; `std.compress.zstd.compress(input) -> Vec<u8>`; `std.compress.zstd.decompress(input, max_out) -> Vec<u8> fails { Error }` |
| `std.hash` | `std.hash.crc32(d: [u8]) -> u32`; `std.hash.fnv1a(d: [u8]) -> u64`; `std.hash.xxh64(data: [u8], seed: u64) -> u64`; `std.hash.wyhash(bytes: [u8], seed: u64) -> u64` |

`std.url.Url` exposes `scheme`, `userinfo`, `host`, `port: Option<u16>`, `path`, `query: Option<str>`, and `fragment: Option<str>`, plus `.href()`, `.origin()`, `.username()`, and `.password()`. `std.enc.Case` is `.Lower` or `.Upper`; `std.enc.Base64` is `.Standard`, `.StandardNoPad`, `.Url`, or `.UrlNoPad`; `std.enc.PercentSet` is `.Component`, `.Path`, `.Query`, or `.Form`. Random draws from `std.rand.seeded` are reproducible and not for secrets; entropy-backed `std.rand.below(std.rand.Bound(n))` needs `std.sys.Random` and fails `std.os.Errno`.

```blood title="src/formats_tests.blood"
namespace demo

@derive(std.Json, Eq)
pub struct Settings {
    pub name: str
    pub retries: u64
}

test "JSON, paths, sort, encodings, URLs, and time" {
    let text = "{\"name\":\"blood\",\"retries\":3}"
    let cfg = std.json.decode<Settings>(text)?
    assert cfg.name == "blood" && cfg.retries == 3
    assert std.json.decode<Settings>(std.json.encode(cfg))? == cfg
    assert std.json.format_pretty(text)? == std.json.encode_pretty(cfg)

    let c = std.json.Cursor.new("{\"name\":\"blood\",\"n\":3}")
    assert c.field("name")?.as_str()? == "blood"
    assert c.field("n")?.as_u64()? == 3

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

    assert std.time.parse_rfc3339("1970-01-01T00:00:00Z")?.ns == 0
    assert std.time.format_rfc3339(std.time.Timestamp { ns: 0 }) == "1970-01-01T00:00:00Z"
}
```

## Services, arguments, and tests

Services live under `std.sys`. A function lists what it needs (`needs { std.sys.Fs }`) and an entry point or test supplies a layer (`provide { std.sys.MemFs } { .. }`). `std.sys.Host` is the lazy bundle of host services: Fs, Clock, Process, Net, Unix, Dns, Poll, Signals, Env, Stdio, Tty, Random, and TlsRoots. `std.os.Libc` and `std.tasks.*` are not in `Host`.

| Service or helper | Signature |
|---|---|
| `std.sys.Fs` | `read(path) -> Vec<u8>`; `read_text(path) -> str fails { IoError, Malformed }`; `write(path, bytes: Vec<u8>)`; `list(dir) -> Vec<DirEntry>`; `exists(path) -> bool`; `make_dir_all(path)`; `remove(path)`; `rename(from, to)`; `copy_file(from, to) -> u64`; all fail `std.sys.IoError` |
| Handle I/O | `open(path, how: std.sys.OpenHow) -> std.os.Fd fails { IoError }`; `write_all(fd, bytes)`; `read_some(fd, mut into: Bytes) -> u64`; `close(move fd)`; `close_quiet(move fd)` |
| `std.sys.write_text` | `write_text(path: str, text: str) needs { std.sys.Fs } fails { std.sys.IoError }` |
| `std.sys.Stdio` | `read_in(mut into: Bytes) -> u64 fails { IoError }` (0 is EOF); `write_out(bytes: [u8]) fails { IoError }`; `write_err_bytes(bytes: [u8]) fails { IoError }`; `eprintln(s)` (cannot fail); `read_all_bytes(cap: u64) -> Bytes`; `write_out_or_broken_pipe(bytes) -> bool` |
| `std.sys.Env` | `var(name) -> Option<str>`; `arg(i) -> Option<str>`; `arg_bytes(i) -> Option<Bytes>`; `arg0_bytes() -> Option<Bytes>`; `hostname() -> str fails { IoError }`; `std.sys.Env.vars() -> Vec<(str, str)> needs { std.sys.Env }` |
| `std.sys.Process` | `std.sys.command(program: str) -> std.sys.Command`; `std.sys.arg(mut cmd, a: str)`; `std.sys.Process.run(cmd) -> std.sys.Output needs { std.sys.Process } fails { std.sys.IoError, std.sys.Nonzero }`; `Output` has `status`, `stdout: str`, `stderr: str`, `timed_out: bool`, `elapsed_ms: u64` |
| `std.sys.Clock` | `now() -> u64`; `wall() -> std.time.Timestamp`; `zone_offset(t) -> i64 fails { IoError }`; `sleep(d: std.time.Duration)` |
| `std.os` | `args() -> Vec<str> needs { std.sys.Env }`; `args_bytes() -> Vec<Bytes>`; `env(name) -> str needs { std.sys.Env } fails { NotFound }`; `print(s)` and `eprint(s)` need `std.os.Libc`; `exit(code: u8)` needs `std.os.Libc` (prefer returning from `main`) |

`std.os.args()` returns the arguments after the program name, so `args[0]` is the first operand. The program's own path is `std.sys.Process.self_path()`. `main` returns `()` or a `u8` exit status. `std.sys.OpenHow` includes `.Read`, `.WriteOnly`, `.Append`, `.Truncate`, `.CreateNew`, and `.ReadWriteCreate`.

:::trap The program name is not in std.os.args()
`std.os.args()` excludes `argv[0]`: with `./tool -l file`, `args[0]` is `-l` and `args[1]` is `file`. Passing `args[1]` as the first operand silently drops it, and indexing `args[0]` on a program run with no operands traps `bounds_check`. Check `args.len()` before reading, and use `std.sys.Process.self_path()` when you need the executable path.
:::

Tests use `test "name" { assert cond }`. `std.test.assert_eq(label, got, want)` and `assert_eq_str(label, got, want)` print both values; `std.test.fail_msg(label)` fails with a message; `std.test.skip(reason)` skips (it needs `std.test.Asserts`). Test layers: `provide { std.sys.MemFs }` for an in-memory filesystem, `std.sys.Clock.Fixed` or `Clock.Test`, `Stdio.Capture`, `Env.Test`, `Random.Fixed`, `Fs.Empty`. `std.r#test.TempDir` is linear: `TempDir.new()`, `with_prefix(p)`, `new_in(base, p)`, `.path()`, `.join(rel)`, `.close(move t)`, `.close_quiet(move t)`, `.keep(move t)`. `std.r#test.MemFs.new()` gives an owned in-memory filesystem with `write`, `read_text`, `list`, and `remove_tree`. `(seed: u64)` tests run seeds 0 through 7; `(seed: u64, mut t: std.Tape)` draws generated input for shrinking.

```blood title="src/services_tests.blood"
namespace demo

@derive(std.Json)
pub struct Settings {
    pub name: str
    pub retries: u64
}

fn load_settings(path: str) -> Settings needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed, std.json.Bad } {
    std.json.decode<Settings>(std.sys.Fs.read_text(path)?)?
}

test "read JSON from MemFs and clean up a TempDir" {
    provide { std.sys.MemFs } {
        std.sys.write_text("settings.json", "{\"name\":\"blood\",\"retries\":3}")?
        let cfg = load_settings("settings.json")?
        assert cfg.retries == 3
    }
    provide { std.sys.Host } {
        let t = std.r#test.TempDir.with_prefix("settings")?
        defer std.r#test.TempDir.close_quiet(move t)
        std.sys.write_text(t.join("a.txt")?, "ok")?
        assert std.sys.Fs.read_text(t.join("a.txt")?)? == "ok"
    }
}

test "run a child process" {
    let cmd = std.sys.command("printf")
    std.sys.arg(mut cmd, "ok")
    provide { std.sys.Host } {
        assert std.sys.Process.run(cmd)?.stdout == "ok"
    }
}
```

## Combined pipelines and related lessons

Read, parse, sort, and encode is the shape of most small command-line tools. This test keeps the service in `provide`, ignores blank lines, defaults a bad number with `??`, and round-trips the result through JSON:

```blood title="src/pipeline_tests.blood"
namespace demo

@derive(std.Json)
pub struct Report {
    pub total: u64
    pub names: Vec<str>
}

test "read counts, sort, and encode" {
    provide { std.sys.MemFs } {
        std.sys.write_text("counts.txt", "3 alpha\n\n1 beta\n")?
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

:::exercise Encode a query URL and parse it back

Using only verified `std.url` and `std.enc` signatures, parse `https://example.com/search?q=blood&n=2` with `std.url.parse`, assert `host == "example.com"`, read `q` from `u.query` with `std.url.query_param`, and parse `n` with `std.num.parse_u64`. Then percent-encode `"a b"` into a `str` with `std.url.encode_component`.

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

For the full tour with ownership commentary, see [standard library tour](std-tour.html). For error-handling patterns that use these signatures, read [error handling with ?, ??, catch, and try](error-handling.html), and for the service model behind `provide`, see [services: needs, fails, and provide](services-needs-fails-provide.html). The [command-line capstone](capstone-cli.html) puts these pieces together.

:::