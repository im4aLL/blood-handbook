Blood's `str` is always valid UTF-8. It is owned storage with a 24-byte header and short strings stored inline (up to 23 bytes); `view str` borrows the same bytes without owning them. The important consequence is that lengths and offsets are counted in bytes, while characters are Unicode scalar values that can span one to four bytes. This lesson covers byte and scalar access, decoding, searching, splitting, formatting, and safe conversion from raw bytes, so you can work with real text without slicing through a scalar.

## Bytes, scalars, and boundaries

`s.len()` is the byte length. `s.byte(i)` returns the `u8` at byte offset `i` and traps `bounds_check` past the end. A byte offset is a character boundary when it is zero, the string length, or the start of a UTF-8 scalar; `s.is_char_boundary(i)` answers that check, and `s.floor_char_boundary(i)` returns the largest boundary at or before `i` (or `s.len()` when `i` is past the end).

Slicing `s[a..b]` checks the bounds and requires both edges to be character boundaries; a split scalar traps `utf8_boundary`. When the range comes from untrusted or computed offsets, use `s.get_view(from, to)` instead: it returns `Option<view str>` and answers `.None` on an out-of-range or mid-scalar range.

```blood
test "bytes and char boundaries" {
    let s = "caf\u{e9}"
    assert s.len() == 5
    assert s.byte(3) == 0xC3u8 && s.byte(4) == 0xA9u8
    assert s.is_char_boundary(3) && !s.is_char_boundary(4)
    assert s.is_char_boundary(5)
    assert s.floor_char_boundary(4) == 3
    let ok: view str = s[3..5]
    assert ok == "\u{e9}"
    assert s.get_view(3, 4) is .None
    assert s.get_view(3, 5) is .Some(_)
}
```

`caf\u{e9}` is five bytes: the three ASCII letters, then `0xC3` `0xA9` for the two-byte scalar. Offset 4 points at the continuation byte `0xA9`, so it is not a boundary.

:::trap Slicing text by byte count
`s[0..n]` traps when `n` lands inside a multi-byte scalar. Use `s.floor_char_boundary(n)` before slicing, or `s.get_view(0, n)` when you want `Option<view str>` instead of a trap. This matters when a maximum byte size comes from a buffer limit, an HTTP header, or a terminal width.
:::

## Characters and decoding

`s.chars()` returns a `std.text.Chars` cursor that borrows `s` as a `view str` and yields `std.text.Char` values. `Char` is a refined `u32`: the value is always a Unicode scalar, excluding UTF-16 surrogates. You can read one as `u32` (`let code: u32 = c`) or pass it to `std.text.push_char` without converting.

`std.text.decode_char(s, at)` decodes the scalar starting at byte `at` and returns `std.text.Decoded { c: Char, len: u64 }`, where `len` is the scalar's UTF-8 byte width. Its contract requires `at < s.len()` and `s.is_char_boundary(at)`, so calling it at the end of the string or mid-scalar traps `requires_violation`. For a bounded view that must never read past a limit, `std.text.decode_char_bounded(s, at, limit)` decodes lossily and returns `len == 0` when there is nothing left.

```blood
test "characters and decoding" {
    let s = "caf\u{e9}"
    assert s.char_count() == 4

    let rebuilt: str = ""
    for c in s.chars() {
        let code: u32 = c
        rebuilt.push_char(c)
        assert code > 0u32
    }
    assert rebuilt == s

    let d = s.decode_char(3u64)
    assert d.len == 2u64
    let cp: u32 = d.c
    assert cp == 233u32
    assert s.scalar_at(0u64) == 99u32
}
```

`char_count()` counts scalars, not bytes. `char_indices()` yields `(byte_offset, Char)` pairs when you need both, and `scalar_at(s, at)` returns the scalar as a `u32`. Iterating `chars()` borrows the string; keep `s` alive while the cursor runs.

## Searching, trimming, and comparison

`find` and `find_from` return a byte offset of the first match and fail `NotFound` when there is none; `find_from` starts at a byte offset and fails when `from` is past the end. `rfind` searches from the right. `contains`, `starts_with`, and `ends_with` return `bool` without failing. `strip_prefix` and `strip_suffix` return the remaining text or fail `NotFound`.

The trim family removes ASCII whitespace only: space, tab, line feed, form feed, and carriage return. `trim()`, `trim_start()`, and `trim_end()` return owned copies; `trim_view()`, `trim_start_view()`, and `trim_end_view()` lend zero-copy `view str` slices. Non-ASCII whitespace such as a no-break space is not removed.

```blood
test "search, trim, and case" {
    let s = "  Blood Lang  "
    assert s.trim() == "Blood Lang"
    assert s.trim_view() == "Blood Lang"
    assert "Blood Lang".starts_with("Blood")
    assert "Blood Lang".ends_with("Lang")
    assert "Blood Lang".contains("d L")
    assert ("Blood Lang".find("Lang") ?? 99u64) == 6u64
    assert ("Blood Lang".find_from("L", 1u64) ?? 99u64) == 6u64
    assert "a_b_c".replace("_", "-") == "a-b-c"

    assert std.text.eq_ignore_ascii_case("Blood", "bLOOD")
    assert std.text.eq_fold("caf\u{e9}", "CAF\u{c9}")
    assert std.text.is_ascii("plain")
    assert !std.text.is_ascii("caf\u{e9}")

    let digit: u8 = '7'
    assert std.text.is_ascii_digit(digit)
    let q: u8 = 'q'
    assert std.text.ascii_upper(q) == 81u8
}
```

ASCII helpers work on bytes and avoid allocation: `is_ascii_space`, `is_ascii_digit`, `is_ascii_upper`, `is_ascii_lower`, `is_ascii_alpha`, `is_ascii_alnum`, `is_ascii_hexdigit`, `ascii_lower`, and `ascii_upper`. For whole strings, `ascii_lower_str` and `ascii_upper_str` fold ASCII letters and copy other bytes unchanged, while `lower` and `upper` apply simple one-scalar Unicode mapping. `eq_ignore_ascii_case` compares ASCII case-insensitively; `eq_fold` compares after simple Unicode case folding and is available as `s.eq_fold(other)`.

## Splitting, lines, and replacing

`split(s, sep)` returns `Vec<str>` with owned parts. An empty separator yields the string as one part, and delimiters keep empty fields (`"a,,b"` gives three parts). `split_views(s, sep)` returns `Vec<view str>` that borrows `s` without copying any part. `split_whitespace` skips runs of ASCII whitespace instead of emitting empty parts.

`lines(s)` splits at `\n`, drops one preceding `\r`, and omits an empty line after a final newline: `lines("")` is empty, `"x\n"` has one line, and `"a\r\nb"` has two. `lines_views` lends the same lines as views. `replace(s, from, to)` replaces non-overlapping matches left to right; an empty or absent `from` returns a copy unchanged. `std.text.join(parts, sep)` builds one string from a `Vec<str>`; zero parts give `""`, one part returns a copy, and `join(split(s, sep), sep)` reproduces `s`.

```blood
test "split, lines, and join" {
    let csv = " red, green ,blue "
    let cells: Vec<str> = []
    for part in csv.split(",") {
        cells.push(part.trim())
    }
    assert std.text.join(cells, "|") == "red|green|blue"

    let rows: Vec<str> = "one\r\ntwo\nthree".lines()
    assert rows.len() == 3 && rows[0] == "one" && rows[2] == "three"
    assert "".lines().len() == 0
    assert "x\n".lines().len() == 1

    let line: str = "a,bb,,ccc"
    let parts: Vec<view str> = line.split_views(",")
    assert parts.len() == 4 && parts[1] == "bb" && parts[2].len() == 0

    assert "aaa".replace("aa", "b") == "ba"
    assert "hello".replace("", "x") == "hello"
}
```

Both `std.text.split_views` and `lines_views` return vectors of views into the original string. Keep the source string alive as long as you read the parts; if the parts must outlive it, use `split` or `lines` (or copy each view with `.to_owned()`).

## Building text, literals, and byte conversion

`+` does not concatenate strings. Build a `str` in place with `push` (another string), `push_byte` (an ASCII byte), `push_char` (a `std.text.Char`), `push_scalar` (a raw `u32`; invalid scalars become `U+FFFD`), `push_ascii`, `push_bool`, `push_u64`, and `push_i64`. `std.text.with_capacity` reserves room for a known size, and `std.text.show(x)` formats any `std.Show` value.

Format string literals are the short form of a push sequence. `"$name"` interpolates a variable, `"${expr}"` interpolates any expression, and `$$` writes a literal dollar sign. Every hole's type needs `Show`; a derived `Show` for an enum prints the type and variant, such as `Status.Open`.

```blood
test "building and decoding text" {
    let s: str = ""
    s.push("count=")
    s.push_u64(42u64)
    s.push(", delta=")
    s.push_i64(-7i64)
    assert s == "count=42, delta=-7"

    let marked: str = ""
    marked.push_char(std.text.Char(65u32))
    marked.push_char(std.text.Char(233u32))
    assert marked == "A\u{e9}"
    assert std.text.show(123u64) == "123"

    let name = "Ada"
    let count = 3u64
    let line = "hi $name (${count + 1})"
    assert line == "hi Ada (4)"

    let pattern = r#"a\d+$"#
    assert pattern == "a\\d+$"
    let note = """
    first
    second
    """
    assert note == "first\nsecond"

    let good: [u8] = [0x61u8, 0x62u8]
    assert std.text.from_utf8_slice(good)? == "ab"
    let raw: Vec<u8> = [0x61u8, 0x62u8]
    assert std.text.from_utf8(raw)? == "ab"
    let bad: [u8] = [0x61u8, 0xFFu8]
    let at: u64 = try {
        let _ = std.text.from_utf8_slice(bad)?
        99
    } catch {
        std.Malformed { at } => at,
    }
    assert at == 1
    assert std.text.from_utf8_lossy(bad) == "a\u{FFFD}"
}
```

Raw strings `r"..."` and `r#"..."#` are verbatim: no escapes and no interpolation, so `r#"a\d+$"#` keeps the backslash and dollar. A block string opens with `"""` followed by a newline, strips the closing line's indentation and the newline before it, and still interpolates. Both forms are handy for queries, regular expression patterns, and multi-line fixtures.

For raw bytes, `std.text.from_utf8_slice(bytes: [u8])` and `std.text.from_utf8(bytes: Vec<u8>)` validate UTF-8 and fail `std.Malformed { at }` at the first invalid byte. `std.text.from_utf8_lossy(bytes)` replaces each maximal ill-formed subsequence with `U+FFFD` instead of failing. `std.bytes.Bytes` and `Vec<u8>` are the building buffers behind these conversions; see [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html) for validation, spans, and decoding without extra copies.

:::note `str.clear()` and pure tests
`std.text.clear(mut s)` keeps a heap string's block for reuse, but it calls into the runtime and makes a pure test uncacheable (`HostEffectful`). In hot pure code, start a fresh `let s = ""` (short strings stay inline) or reuse `std.bytes.Bytes`, whose `.clear()` only resets its length.
:::

:::exercise Truncate on a character boundary
Write `pub fn truncate_utf8(s: str, max_bytes: u64) -> str` that returns an owned copy of the longest prefix of `s` whose byte length is at most `max_bytes` and that ends on a scalar boundary. Test it with `caf\u{e9}!` and limits 4, 5, and 99.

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

`floor_char_boundary` moves back from 4 to 3 because byte 4 is a continuation byte, then clamps 99 to `s.len()`. Slicing at a boundary is safe, the `view str` annotation keeps the slice a borrow, and `.to_owned()` copies it into an owned `str` that can outlive `s`.
:::
:::

## What comes next

Next, [Generics and traits](generics-traits.html) generalizes functions and containers over types, including bounded operations such as ordering and cloning. For the string formatting side, see [Operators, strings, and formatting](operators-strings-formatting.html). For byte buffers and validation without copying, continue with [Bytes, buffers, and UTF-8](bytes-buffers-utf8.html).
