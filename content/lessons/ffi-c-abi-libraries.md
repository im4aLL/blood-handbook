Blood calls C through `extern service` declarations, exports functions with `@export`, and emits native libraries with `--emit staticlib` or `--emit cdylib`.

## Declaring C functions with extern services

```blood title="examples/c-library/package.blood"
Package {
    name: "stats"
    entry: "stats.main"
    ffi: Ffi {
        symbols: ["stats_*"]
        common: Link { c_sources: ["stats.c"] }
    }
}
```

```blood title="examples/c-library/main.blood"
extern service Stats {
    fn mean(xs: [f64]) -> f64 = "stats_mean"
    fn each(xs: [f64], visit: fn(f64, mut Above), mut ctx: Above) = "stats_each"
}

@repr(C) @derive(Copy)
struct Above { limit: f64, count: u64 }

fn count_above(x: f64, mut a: Above) {
    if x > a.limit { a.count += 1 }
}

fn above_mean(xs: [f64]) -> u64 needs { Stats } {
    let a = Above { limit: Stats.mean(xs), count: 0 }
    Stats.each(xs, count_above, mut a)
    a.count
}
```

```c title="examples/c-library/stats.c"
double stats_mean(const double *xs, size_t n) {
    double total = 0;
    for (size_t i = 0; i < n; i++) total += xs[i];
    return n > 0 ? total / (double)n : 0;
}
void stats_each(const double *xs, size_t n, void (*visit)(double x, void *ctx), void *ctx) {
    for (size_t i = 0; i < n; i++) visit(xs[i], ctx);
}
```

- `symbols` lists exact C names or prefix `*` (`@indirect` must be listed explicitly).
- `Link` fields (`common`, `macos`, `linux`, `windows`): `c_sources`, `include_dirs`, `c_flags`, `libs`, `lib_dirs`, `frameworks`, `ld_flags`.
- Native `ld_flags`: `-pthread`, `-L<dir>`, `-Wl,-rpath,<dir>` (macOS allows `@loader_path/lib`; Linux `$ORIGIN` is refused). Windows allows `-Wl,/SUBSYSTEM:WINDOWS` and `-Wl,/DELAYLOAD:<name>.dll`.
- Prebuilt archives use `Ffi.archives: [Archive { target, url, sha256 }]` (`https://` `.tar.gz`/`.zip`, 64 hex chars; fetched into `v1/pkgs/native/<sha256>/`, blocked under `--offline`/`--frozen`/`BLOOD_OFFLINE=1`).
- Callback `fn(...)` uses a Blood trampoline for named `fn` or closure literals. Stored C function pointers use `std.ffi.CFn<fn(...) -> ...>` (`Option<CFn<F>>` is nullable; `CFn.from_raw` needs `std.Unsafe`).
- Functions returning negative + `errno` declare `fails { std.os.Errno }`.

## Strings, slices, pointers, and buffers

| Blood declaration | C shape |
|---|---|
| `u8`, `i64`, `f64`, `bool` | Scalar (`bool` as 0/1) |
| `xs: [T]` / `mut xs: [T]` | `const T *` / `T *` plus `size_t` length |
| `@ptr xs: [T]` / `@ptr mut xs: [T]` | Flat `const T *` / `T *`, no length |
| `@ptr xs: Option<[T]>` | Flat `T *`, `NULL` for `.None` |
| `s: S` / `mut s: S` / `move s: S` (flat `@repr(C)`) | `const S *` / `S *` / `S` by value |
| `x: str` (read param on import) | NUL-checked `const char *` |
| `s: std.ffi.CStr` | NUL-terminated `const char *` |
| `std.ffi.Ptr<T>` / `MutPtr<T>` | `const T *` / `T *` (`Option` is nullable) |
| `std.ffi.CSize` | `size_t` |
| `fn(...)` / `std.ffi.CFn<...>` | Trampoline / function pointer |

Fixed-size arrays `[T; N]` do not cross directly; use `[T]` or `@ptr [T]`.

```blood
extern service Strlen {
    fn strlen(p: std.ffi.CStr) -> std.ffi.CSize = "strlen"
}

pub fn byte_len(text: str) -> u64 needs { Strlen, std.mem.Arena } fails { std.Malformed } {
    let c: std.ffi.CStr = std.ffi.CStr.from_str(text)?
    Strlen.strlen(c).to_u64() // 5 for "hello"
}
```

- `c"..."` is a static zero-alloc `CStr`. `CStr.from_str` / `from_bytes` copy into `Arena` and fail `std.Malformed` on interior NUL; `to_str()` checks UTF-8.
- `Ptr`/`MutPtr` `raw`, `null`, `is_null`, and `CSize.from_u64`/`to_u64` need no `std.Unsafe`; `from_raw`, `read`, `write`, `add`, `byte_add` require a local `std.Unsafe` (only in packages with `ffi:`).
- Scalar out-params `mut x: T` pass a non-null pointer. No mutable globals: use a `mut` struct/slice or a `std.hot` handle.
- `std.os.Libc` is not in `std.sys.Host`: declare `ffi: Ffi {}` and provide `std.os.Libc` explicitly (prefer `Stdio.write_out` and `main() -> u8`).

:::trap A C pointer is not an owner
Blood can free a buffer after its last Blood use while C still holds the pointer. Pin with `defer keep(v)` (`priv fn keep<T>(_v: T) {}`), never return pointers into Blood allocations from `@export`, and use `Option<Ptr<T>>`/`MutPtr`/`CStr` when `NULL` is valid (non-option null traps on entry).
:::

## Calling Blood from C

`@export("c_name")` requires a non-generic `pub fn` with no `fails` and only non-`@indirect` extern services in `needs`. Slices cannot be returned; use a size query (`NULL, 0`) followed by a caller buffer (`(NULL, n)` with `n > 0` traps).

```bash title="Terminal"
blood build words --release --emit staticlib --emit-header words.h -o libwords.a
cc host.c libwords.a -pthread -ldl -o host
```

```c title="examples/c-host/host.c (excerpt)"
#define TEXT(s) (const uint8_t *)(s), strlen(s)
static void check_trap(void) {
    if (blood_last_trap_code() != 0) { fprintf(stderr, "%s\n", blood_last_trap_msg()); exit(1); }
}
size_t size = words_tidy(TEXT(text), NULL, 0);
check_trap();
char *tidy = calloc(size + 1, 1);
words_tidy(TEXT(text), (uint8_t *)tidy, size);
check_trap();
```

- `--emit-header` declares exports plus `blood_thread_enter`, `blood_thread_leave`, `blood_last_trap_code`, `blood_last_trap_msg`, and `blood_cdylib_last_trap`.
- `--rt-prefix NAME` renames runtime hooks and hides `staticlib` internals so multiple Blood static libraries can link together.
- Traps in exports end the call (skipping `defer`s); check `blood_last_trap_code()` immediately on the same thread. Traps in callbacks exit 101.
- `--emit staticlib` supports Apple arm64 and Linux ELF (glibc/musl) without external `libs`/`lib_dirs`/`frameworks`/`ld_flags`. Use `@c_fn` (`signal_safe: true` for signal handlers) for functions C calls by name.
- Same-package `main`, tests, or needs-free exports can call `@export` directly; expose a plain `pub fn` for other Blood callers.

## C headers with abi.C

Add `Dep { name: "abi", source: .Blood }` to derive C11 declarations with `_Static_assert` checks:

```blood
@repr(C) @derive(abi.C, Copy)
pub struct Quad {
    rect: simd<f32, 4>
    color: u32
}
// abi.C.c_decl(Option<Quad>.None) emits struct Quad + _Static_assert checks
```

- `abi.c_header("TYPES_H", [d1, d2])` wraps declarations in an include guard.
- `@derive(abi.C)` on a non-generic `fn` or `extern service` emits `C_for_<name>() -> str`.
- `@repr(C, uN|iN)` tags payload enums with an integer tag.

## Permissions, Clang, and WebAssembly imports

```blood title="package.blood"
Package {
    name: "counter"
    entry: "counter.main"
    deps: [
        Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] }
    ]
}
```

- External C deps require `allow_ffi: true` or a root `Grant { via, source, allow_ffi: true }` (trusted native code, not a sandbox). `allow_callbacks` lists exact `@export`/`@c_fn` names for `.Blood` and `.Git` deps.
- `allow_ffi` lets a root `main`/test `provide` a direct dep's C service, but not `std.os.Libc`, `std.Unsafe`, `@indirect`, `test_deps`, or transitive deps.
- Requires Clang 16+ (`BLOOD_CC`, named `clang` or `<triple>-clang`). Wasm links need wasm32 Clang + `wasm-ld` (`BLOOD_WASM_LD`).

```blood title="package.blood"
Package {
    name: "hosted"
    entry: "hosted.main"
    ffi: Ffi {
        symbols: ["host_step"]
        common: Link { ld_flags: ["--allow-undefined"] }
    }
}
```

Allowed wasm `ld_flags`: `--allow-undefined`, `--export-memory`, `-L<dir>`. Wasm is single-threaded (`Tasks.width() == 1`, SIMD128 on unless `BLOOD_CPU=-mno-simd128`). See [WebAssembly and browser targets](wasm-browser-targets.html).

:::exercise Pass a slice as a flat pointer
Declare `fill_i32(int32_t *out, uint32_t n)` in `fill.c` (`out[i] = i`) and bind it in an `extern service` using `@ptr mut` so Blood omits the hidden length argument.

:::answer
```blood title="package.blood"
Package {
    name: "fill"
    ffi: Ffi {
        symbols: ["fill_i32"]
        common: Link { c_sources: ["fill.c"] }
    }
}
```

```c title="fill.c"
#include <stdint.h>
void fill_i32(int32_t *out, uint32_t n) {
    for (uint32_t i = 0; i < n; i++) out[i] = (int32_t)i;
}
```

```blood title="fill.blood"
namespace fill

extern service Fill {
    fn fill_i32(@ptr mut out: [i32], n: u32) = "fill_i32"
}

test "C fills the slice through a flat pointer" {
    provide { Fill } {
        let out: [i32; 4] = [0; 4]
        Fill.fill_i32(mut out, 4)
        assert out[0] == 0 && out[1] == 1 && out[2] == 2 && out[3] == 3
    }
}
```
Without `@ptr`, Blood passes `(int32_t *out, size_t len)`, mismatching `fill_i32`.
:::
:::

## What comes next

Continue with [WebAssembly and browser targets](wasm-browser-targets.html), [Capstone: Build a command-line app](capstone-cli.html), or [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
