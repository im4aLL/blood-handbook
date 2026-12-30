`str` is always valid UTF-8 (24-byte header, up to 23 bytes inline), and `view str` borrows those bytes without owning them. Lengths and offsets are in bytes; characters are Unicode scalar values.

## Bytes, scalars, and boundaries

```blood
let s = "caf\u{e9}"
s.len()                    // 5 bytes (0xC3 0xA9 for e-acute)
s.byte(3)                  // 0xC3u8 (traps bounds_check past end)
s.is_char_boundary(4)      // false (continuation byte)
s.floor_char_boundary(4)   // 3
let ok: view str = s[3..5] // "\u{e9}" (traps utf8_boundary if split)
s.get_view(3, 4)           // .None
s.get_view(3, 5)           // .Some("\u{e9}")
```

:::trap Slicing by byte count
`s[0..n]` traps `utf8_boundary` if `n` lands mid-scalar. Call `s.floor_char_boundary(n)` first or use `s.get_view(0, n)`.
:::

## Characters and decoding

```blood
let s = "caf\u{e9}"
s.char_count()             // 4 scalars
for c in s.chars() {
    let code: u32 = c      // std.text.Char is a refined u32
}
let d = s.decode_char(3u64)
d.len                      // 2 bytes; d.c is 233u32
s.scalar_at(0u64)          // 99u32 ('c')
```

- `chars()` borrows `s` as `view str`; `char_indices()` yields `(byte_offset, Char)`.
- `decode_char(s, at)` requires `at < s.len()` and `is_char_boundary(at)` (else `requires_violation`).
- `decode_char_bounded(s, at, limit)` decodes lossily and returns `len == 0` at the limit.

## Searching, trimming, and comparison

```blood
let s = "  Blood Lang  "
s.trim()                                 // "Blood Lang" (owned)
s.trim_view()                            // "Blood Lang" (borrowed)
"Blood Lang".find("Lang") ?? 99u64       // 6 (fails NotFound)
"Blood Lang".find_from("L", 1u64)        // 6
std.text.eq_ignore_ascii_case("Blood", "bLOOD") // true
std.text.eq_fold("caf\u{e9}", "CAF\u{c9}")      // true
std.text.is_ascii("plain")               // true
std.text.ascii_upper('q')                // 81u8 ('Q')
```

- Search: `find`, `find_from`, `rfind`, `strip_prefix`, `strip_suffix` (fail `NotFound`); `contains`, `starts_with`, `ends_with` (`bool`).
- Trim (`trim`, `trim_start`, `trim_end`, plus `_view` variants) strips ASCII whitespace only.
- Byte helpers: `is_ascii_space`, `is_ascii_digit`, `is_ascii_upper`, `is_ascii_lower`, `is_ascii_alpha`, `is_ascii_alnum`, `is_ascii_hexdigit`, `ascii_lower`, `ascii_upper`. String case: `ascii_lower_str`, `ascii_upper_str`, `lower`, `upper`.

## Splitting, lines, and replacing

```blood
let parts = " red, green ,blue ".split(",")         // Vec<str>
let views: Vec<view str> = "a,bb,,ccc".split_views(",") // 4 borrowed views
let rows = "one\r\ntwo\nthree".lines()              // 3 lines (strips \r)
"aaa".replace("aa", "b")                            // "ba" (non-overlapping)
std.text.join(parts, "|")                           // join Vec<str>
```

- `split(s, sep)` keeps empty fields (`"a,,b"` -> 3 parts); `split_whitespace` skips runs.
- `lines` / `lines_views` omit a trailing empty line after `\n` (`"x\n"` -> 1 line, `""` -> 0).
- Views from `split_views` / `lines_views` borrow the source string; call `.to_owned()` to outlive it.

## Building text and UTF-8 conversion

```blood
let s: str = ""
s.push("count="); s.push_u64(42u64)   // "count=42"
s.push_char(std.text.Char(233u32))    // appends '\u{e9}'
let line = "hi $name (${count + 1})"  // interpolation requires Show

let bad: [u8] = [0x61u8, 0xFFu8]
std.text.from_utf8_slice(bad)         // fails std.Malformed { at: 1 }
std.text.from_utf8_lossy(bad)         // "a\u{FFFD}"
```

- Push helpers: `push`, `push_byte`, `push_char`, `push_scalar` (invalid -> `U+FFFD`), `push_ascii`, `push_bool`, `push_u64`, `push_i64`.
- Preallocate with `std.text.with_capacity(n)`. Raw strings `r#"..."#` disable escapes/interpolation; `"""..."""` strips closing indentation and interpolates.
- `from_utf8_slice([u8])` and `from_utf8(Vec<u8>)` fail `std.Malformed { at }`. See [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html).

:::note `str.clear()` and pure tests
`std.text.clear(mut s)` makes a pure test uncacheable (`HostEffectful`). In pure code, use `let s = ""` or reuse `std.bytes.Bytes`.
:::

:::exercise Truncate on a character boundary
Write `pub fn truncate_utf8(s: str, max_bytes: u64) -> str` returning an owned copy of the longest prefix at most `max_bytes` ending on a scalar boundary. Test with `"caf\u{e9}!"` and limits 4, 5, 99.

:::answer
```blood
pub fn truncate_utf8(s: str, max_bytes: u64) -> str {
    let end: u64 = s.floor_char_boundary(max_bytes)
    let tail: view str = s[0..end]
    tail.to_owned()
}

test "truncate_utf8 stops on a boundary" {
    let s = "caf\u{e9}!"
    assert truncate_utf8(s, 4u64) == "caf"
    assert truncate_utf8(s, 5u64) == "caf\u{e9}"
    assert truncate_utf8(s, 99u64) == s
}
```
:::
:::

## Next

Continue with [Generics and traits](generics-traits.html), [Operators, strings, and formatting](operators-strings-formatting.html), or [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html).
