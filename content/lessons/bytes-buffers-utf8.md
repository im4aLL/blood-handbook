Blood separates raw bytes from validated UTF-8 text so you validate once at the boundary instead of everywhere.

## Four ways to hold bytes

| Type | Ownership | 64-bit shape | Typical use |
|---|---|---|---|
| `[u8]` | Borrows | Pointer + length | Params, scanning, slicing |
| `str` | Owned / borrowed | 24B (23B inline) | Validated UTF-8 text |
| `Vec<u8>` | Owns | 24B `{ ptr, len, cap }` | Store or return raw bytes |
| `std.bytes.Bytes` | Owns | 24B `buf<u8>` + len | Accumulate input/output in place |

```blood
fn first_byte(d: [u8]) -> u8 { d[0] }

let buf = std.bytes.Bytes.with_capacity(8)
buf.push_str("abc")
first_byte(buf)               // 'a' (auto-borrows)
first_byte("hi")              // 'h' (auto-borrows)
let v = std.bytes.of_str("x") // copies UTF-8 into Vec<u8>
```

`Bytes` cannot be indexed or looped over directly; read via `view_of()`, `view_range(from, to)`, or `byte(i)`.

## Building and editing a `Bytes` buffer

```blood
let b = std.bytes.Bytes.with_capacity(16)
b.push_byte(0x41)
b.push_str("BC")
b.push_bytes([0x44u8, 0x45u8])
b.push_u64(42)
b.push_u32_be(0x01020304)     // raw big-endian bytes

let raw: [u8] = b.slice_mut(0, b.len())
raw[0] = 'a'                  // mutate in place
b.clear()                     // len = 0, keeps capacity
let v: Vec<u8> = b.into_vec() // zero-copy transfer
```

- Constructors: `Bytes.new()`, `with_capacity(n)`, `zeroed(n)`, `Bytes.from_vec(move v)`.
- Endian appends: `push_u{16,24,32,64}_{le,be}`; matching `put_*` overwrite inside `0..len()` (trap `bounds_check` outside).
- Length edits: `resize(new_len, fill)`, `truncate(len)`, `consume(count)` (shifts tail to `0`; invalidate saved offsets).

## UTF-8 validation and scalar boundaries

```blood
let bad: [u8] = [0x61u8, 0xffu8]
std.bytes.is_valid_utf8(bad)       // false
std.bytes.validate_utf8(bad)       // fails std.Malformed { at: 1 }
std.text.from_utf8_lossy(bad)      // "a\u{FFFD}"

let s = "a\u{e9}"                  // 3 bytes, 2 scalars
s.is_char_boundary(2)              // false
s.floor_char_boundary(2)           // 1
std.text.get_view(s, 1, 2)         // .None
```

- Zero-copy validation: `validate_utf8(d)`, `is_valid_utf8(d)`, `Bytes.into_str(move b)`, `Bytes.into_str_lossy(move b)`.
- Copying validation: `std.bytes.to_str(d)` / `std.text.from_utf8_slice(d)`, `std.text.from_utf8(v)`, `Bytes.to_str()`, `to_str_range(from, to)`, `to_str_ascii`.

:::trap `to_str` is a validation boundary
`Fs.read_text` and `to_str` fail `std.Malformed` on invalid UTF-8. For arbitrary binary input, use `Fs.read` and `from_utf8_lossy`.
:::

## Reading and writing bytes

```blood
pub fn stdin_text() -> str
    needs { std.sys.Stdio }
    fails { std.sys.IoError, std.Malformed } {
    let buf = std.bytes.Bytes.new()
    while std.sys.Stdio.read_in(mut buf)? > 0 {}
    buf.to_str()?
}
```

- **`std.sys.Fs`:** `read(path) -> Vec<u8>`, `read_text(path) -> str`, `read_into(path, mut buf)`, `write(path, bytes)`, `write_text(path, text)`, `open`/`write_all`/`close_quiet(move fd)`.
- **`std.sys.Stdio`:** `read_in(mut buf)` (`0` = EOF), `read_all_bytes(cap)` (fails `IoKind.Invalid` past `cap`; pass `std.u64.MAX` for none), `write_out(bytes)`, `write_err_bytes(bytes)`, `eprintln(s)`.

## Binary records with `bind.Pack`

```blood
@derive(Eq, bind.Pack)
pub enum Event { Tick { seq: u64 }, Stop }

let ev = Event.Tick { seq: 7 }
let out = std.buf.new<u8>()
ev.pack(mut out)
let r = bind.reader(out.view_of())?
let dec: Event = bind.Pack.unpack(out.view_of(), mut r)?
bind.finished(out.view_of(), r)?   // rejects trailing bytes
```

- Encodes fields positionally with canonical unsigned varints (`u16`/`u32`/`u64`) and ZigZag (`i8`-`i64`, `-1` -> `0x01`). Non-canonical varints fail `std.Malformed`.
- `bind.reader` enforces a 16 MiB default limit (`bind.TooLarge`). No version prefix; add your own magic/version.
- Zero-alloc cursor: `std.bytes.Reader.new(bytes)` (`u8`, `u16_le`, `u64_be`, `take`, `skip`).

:::tip Reuse one `Bytes` buffer
Keep a `Bytes` across loop iterations, call `clear()` between items, and copy runs with `push_bytes(slice)`.
:::

:::exercise Frame a payload
Write `frame(payload: [u8], mut out: std.bytes.Bytes)` that appends a big-endian `u32` length slot, then the payload, then patches the slot with `put_u32_be`.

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
:::
:::

## Next

Continue with [Services: needs, fails, and provide](services-needs-fails-provide.html), [Text and Unicode](text-unicode.html), [Collections](collections.html), or [Capstone: Build a command-line app](capstone-cli.html).
