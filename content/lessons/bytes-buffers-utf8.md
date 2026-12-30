Bytes arrive from the outside world first: files, pipes, sockets, and command-line arguments are all byte sequences. Text is a narrower promise. Blood keeps those layers separate with `[u8]`, `Vec<u8>`, `std.bytes.Bytes`, and `str`, so you choose where validation happens instead of paying for it everywhere.

This lesson shows how the four byte and text types relate, how to build and edit a growable `Bytes` buffer in place, how UTF-8 validation and boundary rules work on `str`, and how to read and write raw bytes through `std.sys.Fs` and `std.sys.Stdio`. It also covers `bind.Pack` for compact binary records.

## Four ways to hold bytes

| Type | Ownership | Shape on 64-bit hosts | Typical use |
|---|---|---|---|
| `[u8]` | Borrows | Pointer and length | Function parameters, scanning, slicing |
| `str` | Owned or borrowed | 24 bytes, up to 23 inline | Validated UTF-8 text |
| `Vec<u8>` | Owns | 24 bytes `{ ptr, len, cap }` | Store or return raw bytes |
| `std.bytes.Bytes` | Owns | 24-byte `buf<u8>` plus length | Read input, append output in place |

A parameter typed `[u8]` accepts an array, a `str`, a `Vec<u8>`, or a `Bytes` directly. All four auto-borrow to `[u8]` without `.view_of()` or a copy:

```blood
fn first_byte(d: [u8]) -> u8 { d[0] }

test "read byte views borrow without copying" {
    let buf = std.bytes.Bytes.with_capacity(8)
    buf.push_str("abc")
    let v: Vec<u8> = std.bytes.of_str("xyz")
    assert first_byte(buf) == 'a'
    assert first_byte(v) == 'x'
    assert first_byte("hi") == 'h'
}
```

`std.bytes.of_str(s)` copies a string's UTF-8 bytes into a new `Vec<u8>`. `str` is always valid UTF-8. `[u8]` and `Vec<u8>` make no such promise, and `Bytes` is for bytes you are still collecting. `Bytes` cannot be indexed or looped over directly; read it through `view_of()`, `view_range(from, to)`, or `byte(i)`.

## Building and editing a Bytes buffer

`Bytes.new()` starts empty and grows on demand. `Bytes.with_capacity(n)` sets `len` to `0` while reserving room for `n` bytes, so a hot loop does not reallocate on every push. `Bytes.zeroed(n)` instead starts with `n` zero-filled bytes. `len()` reports filled bytes and `cap()` reports the reserved room.

Appending is explicit about what you mean. Text helpers append decimal text; `push_u*` and `push_i*` append decimal digits. The endian helpers append raw binary bytes:

```blood
test "append text and raw integers" {
    let text = std.bytes.Bytes.with_capacity(16)
    text.push_byte(0x41)
    text.push_str("BC")
    text.push_bytes([0x44u8, 0x45u8])
    text.push_u64(42)
    text.push_i64(-7)
    assert text.to_str()? == "ABCDE42-7"

    let raw = std.bytes.Bytes.with_capacity(14)
    raw.push_u16_le(0x1234)
    raw.push_u32_be(0x01020304)
    raw.push_u64_le(1)
    assert raw.len() == 14
    assert raw.byte(0) == 0x34 && raw.byte(1) == 0x12
    assert raw.byte(2) == 0x01 && raw.byte(5) == 0x04
    assert raw.byte(6) == 0x01 && raw.byte(13) == 0x00
}
```

The full raw append set is `push_u16_le`, `push_u16_be`, `push_u24_le`, `push_u24_be`, `push_u32_le`, `push_u32_be`, `push_u64_le`, and `push_u64_be`. The matching `put_*` methods overwrite four or eight bytes at an existing offset inside `0..len()` and trap `bounds_check` outside it. Use `push_bytes(data[a..b])` when copying an existing slice rather than pushing byte by byte.

`clear()` drops every byte but keeps the allocation, so the next write reuses the same block. `view_of()` returns all filled bytes as `[u8]`; `view_range(from, to)` returns a subslice; `slice_mut(from, to)` returns a writable `[u8]` into `0..len`, trapping `bounds_check` when the range is out of bounds. To transfer storage without copying, use `into_vec(move b)` and `Bytes.from_vec(move v)`:

```blood
test "mutate in place, clear, and transfer storage" {
    let buf = std.bytes.Bytes.with_capacity(8)
    buf.push_str("hello")
    let n = buf.len()
    let bytes: [u8] = buf.slice_mut(0, n)
    bytes[0] = 'H'
    assert buf.to_str()? == "Hello"

    buf.clear()
    assert buf.len() == 0 && buf.cap() >= 8
    let v: Vec<u8> = buf.into_vec()
    assert v.len() == 0
}
```

`resize(new_len, fill)` both truncates and grows, filling newly exposed bytes instead of exposing uninitialized memory. `truncate(len)` keeps a prefix, and `consume(count)` drops a prefix by moving the tail to offset `0`; saved offsets into the old buffer must be adjusted or discarded after `consume`.

## UTF-8 validation and scalar boundaries

`str` is UTF-8 text, and its length is measured in bytes, not characters. `s.len()` is the byte count; `s.char_count()` counts Unicode scalar values; `s.chars()` walks scalars with a `u32` binder. Byte slicing `s[a..b]` traps `utf8_boundary` when either edge splits a scalar, so check boundaries or use a checked lookup.

`std.bytes.validate_utf8(d)` validates a byte slice without allocating, failing `std.Malformed { at }` at the first invalid byte. `std.bytes.is_valid_utf8(d)` answers a `bool`. `std.bytes.to_str(d)` validates and copies into an owned `str`. `Bytes.to_str()` does the same for the filled bytes; `Bytes.into_str(move b)` validates and transfers the buffer into a `str` without copying. `to_str_range(from, to)` validates a range, and `Bytes.into_str_lossy(move b)` or `std.text.from_utf8_lossy(d)` replaces each ill-formed sequence with `U+FFFD` instead of failing.

`std.text.from_utf8_slice(d)` is the text-side spelling of `std.bytes.to_str(d)`. `std.text.from_utf8(v)` validates a `Vec<u8>` and copies it into an owned `str`. `std.bytes.to_str_ascii` and `Bytes.to_str_ascii` additionally reject every byte at or above `128`.

```blood
test "invalid bytes fail with an offset" {
    let bad: [u8] = [0x61u8, 0xffu8]
    assert !std.bytes.is_valid_utf8(bad)
    let at: u64 = try {
        std.bytes.validate_utf8(bad)?
        99
    } catch {
        std.Malformed { at } => at,
    }
    assert at == 1
    assert std.text.from_utf8_lossy(bad).char_count() == 2
}

test "byte length and scalar boundaries differ" {
    let b = std.bytes.Bytes.with_capacity(4)
    b.push_byte(0x61)
    b.push_byte(0xc3)
    b.push_byte(0xa9)
    let s = b.to_str()?
    assert s.len() == 3
    assert s.char_count() == 2
    assert s.is_char_boundary(1)
    assert !s.is_char_boundary(2)
    assert s.floor_char_boundary(2) == 1
    let first: view str = s[0..1]
    assert first == "a"
    assert std.text.get_view(s, 1, 2) is .None
    let scalars: u64 = 0
    for _c: u32 in s.chars() { scalars += 1 }
    assert scalars == 2
}
```

The bytes `0x61`, `0xc3`, and `0xa9` are `a` followed by a two-byte scalar. The string is three bytes long and two scalars long. Offset `2` is inside the scalar, so `is_char_boundary(2)` is false, `floor_char_boundary(2)` rounds back to `1`, and `std.text.get_view(s, 1, 2)` returns `.None` instead of trapping. Use `get_view` when the range came from untrusted input; `s[a..b]` is fine after you have checked boundaries.

:::trap `to_str` is a validation boundary
`Bytes.to_str()` and `std.bytes.to_str(d)` return owned text and can allocate, while `Bytes.into_str(move b)` transfers the existing buffer. `Fs.read_text` also validates and fails `Malformed` on non-UTF-8; read raw bytes with `Fs.read` and decode with `from_utf8_lossy` when the input may be arbitrary binary data.
:::

## Reading and writing bytes

`std.sys.Fs.read(path)` returns `Vec<u8>` and fails `std.sys.IoError`. `std.sys.Fs.read_text(path)` returns an owned `str` and fails `std.sys.IoError` or `std.Malformed`. `std.sys.Fs.read_into(path, mut data)` appends a whole file to an existing `Bytes` buffer so one buffer can serve many reads; call `data.clear()` first to replace. `std.sys.Fs.write(path, bytes)` replaces a file with a `Vec<u8>` of bytes; `std.sys.write_text(path, text)` is the text convenience wrapper. For streaming, open a descriptor with `Fs.open` and use `Fs.write_all(fd, bytes)`; close it with `Fs.close_quiet(move fd)`.

On the standard streams, `std.sys.Stdio.read_in(mut buf)` reads once onto the end of a `Bytes` and returns how many bytes landed, with `0` meaning end of input. `std.sys.Stdio.read_all_bytes(cap)` reads to end of input into a `Bytes`, failing `IoKind.Invalid` once more than `cap` bytes are available; pass `std.u64.MAX` when no limit is needed. `std.sys.Stdio.write_out(bytes)` writes raw bytes to standard output without a newline and fails `std.sys.IoError`; `write_err_bytes(bytes)` does the same for standard error. `eprintln(s)` writes a string plus a newline to standard error and drops any write failure.

```blood
pub fn stdin_text() -> str
    needs { std.sys.Stdio }
    fails { std.sys.IoError, std.Malformed } {
    let buf = std.bytes.Bytes.new()
    while std.sys.Stdio.read_in(mut buf)? > 0 {}
    buf.to_str()?
}

pub fn file_bytes(path: str) -> Vec<u8>
    needs { std.sys.Fs }
    fails { std.sys.IoError } {
    let buf = std.bytes.Bytes.new()
    std.sys.Fs.read_into(path, mut buf)?
    buf.into_vec()
}

pub fn copy_to_stdout(path: str) -> ()
    needs { std.sys.Fs, std.sys.Stdio }
    fails { std.sys.IoError } {
    let data: Vec<u8> = std.sys.Fs.read(path)?
    std.sys.Stdio.write_out(data.view_of())?
}
```

### Binary records with bind.Pack

For fixed-layout binary records, `@derive(bind.Pack)` generates a positional encoder and decoder. `@derive(bind.Pack)` writes `pack` and `unpack` in declaration order with no field tags, using canonical unsigned varints for `u16`, `u32`, and `u64` and ZigZag for `i8` through `i64` (`-1` encodes as `0x01`, not the LEB128 `0x7F`). Decoding rejects non-canonical varints such as `80 00` with `std.Malformed`.

```blood
@derive(Eq, bind.Pack)
pub enum Event {
    Tick { seq: u64 }
    Stop
}

test "pack and unpack an event" {
    let ev = Event.Tick { seq: 7 }
    let out = std.buf.new<u8>()
    ev.pack(mut out)
    let raw: [u8] = out.view_of()
    let r = bind.reader(raw)?
    let dec: Event = bind.Pack.unpack(raw, mut r)?
    bind.finished(raw, r)?
    assert dec == ev
}
```

`bind.reader(bytes)` enforces a 16 MiB default limit and fails `bind.TooLarge` past it; `bind.finished(bytes, r)` rejects trailing bytes. For writing into a pre-sized slice without allocating, `bind.varint_len(x)` gives the encoded width and `bind.put_u64_varint(mut dst, at, x)` writes at an offset and returns the number of bytes written. For a general binary format field by field, `std.bytes.Reader.new(bytes)` is a zero-allocation `Copy` cursor with `u8()`, `u16_le()`, `u64_be()`, `take(n)`, and `skip(n)`; build output in `Vec<u8>` with its `push_u*` and `put_u*` methods. `bind.Pack` carries no version prefix; add your own magic and version when bytes cross builds or processes.

:::tip Reuse one Bytes buffer
Keep a `Bytes` buffer across loop iterations and call `clear()` between items. Its capacity stays allocated, and `push_bytes(slice)` copies a whole run at once. This avoids repeated allocations and keeps output formatting out of the allocation path.
:::

:::exercise Frame a payload
Write `frame(payload: [u8], mut out: std.bytes.Bytes)` that appends a big-endian `u32` length slot, then the payload, then patches the slot with the payload length. Use `push_u32_be`, `push_bytes`, and `put_u32_be`.

:::answer
```blood
pub fn frame(payload: [u8], mut out: std.bytes.Bytes) {
    let at = out.len()
    out.push_u32_be(0)
    out.push_bytes(payload)
    out.put_u32_be(at, payload.len().to_u32())
}

test "frame writes length then payload" {
    let out = std.bytes.Bytes.with_capacity(16)
    frame("hi", mut out)
    assert out.len() == 6
    assert out.byte(0) == 0 && out.byte(3) == 2
    assert out.byte(4) == 'h' && out.byte(5) == 'i'
}
```

`out.len()` before the first push is the offset where the length belongs. `put_u32_be` writes only within `0..len()`, and after `push_bytes` the slot is still in range, so the frame is complete without a second buffer. The length conversion assumes the payload fits in `u32`; check `payload.len() <= std.u32.MAX.to_u64()` before narrowing if that cannot be guaranteed.
:::
:::

## What comes next

Next, learn how functions declare host access and fallible behavior in [Services: needs, fails, and provide](services-needs-fails-provide.html). For text operations on validated strings, read [Text and Unicode](text-unicode.html), and for byte slices and owned buffers as containers, see [Collections: arrays, slices, Vec, Map, and Set](collections.html). The [Capstone: Build a command-line app](capstone-cli.html) puts byte input, text validation, and file IO together in one program.
