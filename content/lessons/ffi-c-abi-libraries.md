Blood calls C through `extern service` declarations, exports Blood functions to C with `@export`, and builds native libraries with `blood build --emit staticlib` or `--emit cdylib`. The same boundary also has a WebAssembly flavor, where C symbols become host imports and exports follow the wasm C ABI. Getting this right means understanding how Blood strings, slices, structs, and pointers cross the boundary, which calls are safe to make, and which package permissions enable native code.

This lesson follows Blood 0.0.27's FFI guide and the tested `examples/c-library` and `examples/c-host` projects. You will declare C functions, pass strings and slices safely, build libraries for C callers, generate C declarations with `abi.C`, configure package permissions, and build WebAssembly modules that import C symbols. Blood is pre-alpha, so verify generated headers and platform link flags on your target before shipping.

## Declaring C functions with extern services

A package that calls C declares an `ffi` block in `package.blood`. `symbols` lists the exact C names it may link, or a prefix ending in `*`; `@indirect` is not matched by `*` and must be listed explicitly. C sources and link settings go in `common`, `macos`, `linux`, or `windows` `Link` records.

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

`Link` accepts `c_sources`, `include_dirs`, `c_flags`, `libs`, `lib_dirs`, `frameworks`, and `ld_flags`. For an installed library, list its functions in `symbols` and put its name in `libs` (for example `libs: ["z"]` for zlib); add `lib_dirs` or `include_dirs` for a library inside the package, and set `LIBRARY_PATH` or `LD_LIBRARY_PATH`/`DYLD_LIBRARY_PATH` if the linker or runtime cannot find it. Native `ld_flags` accepts `-pthread`, `-L<dir>` (no space; an in-package `vendor/lib` or a system directory), and `-Wl,-rpath,<dir>` for system directories such as `/usr/lib`, `/usr/local/lib`, and `/opt/homebrew/lib`. On macOS, `-Wl,-rpath,@loader_path/lib` loads a sibling `lib/`; Linux `$ORIGIN` is refused. Windows accepts `-Wl,/SUBSYSTEM:WINDOWS` and `-Wl,/DELAYLOAD:<name>.dll` (a bare ASCII basename up to 64 bytes, which auto-links `delayimp`). Prebuilt archives use `Ffi.archives: [Archive { target, url, sha256 }]`: the target is a short target name, the URL must be an `https://` `.tar.gz` or `.zip`, and the SHA-256 is 64 hex characters. Blood fetches and verifies archives on demand (or with `blood pkg fetch`) into `v1/pkgs/native/<sha256>/`, wires `include/` and `lib/`, and blocks the fetch under `--offline`, `--frozen`, or `BLOOD_OFFLINE=1`.

An `extern service` declares the C functions and binds each op to a symbol with `= "name"`. Slices cross as a pointer and a length in that order, so the `f64` slice below matches `const double *xs, size_t n` in C.

```blood title="examples/c-library/main.blood"
/// Calls the small C library in `stats.c`, which also calls back into Blood.
namespace stats

/// The C functions. A `[f64]` passes the pointer and the length, in that order.
extern service Stats {
    fn mean(xs: [f64]) -> f64 = "stats_mean"
    fn each(xs: [f64], visit: fn(f64, mut Above), mut ctx: Above) = "stats_each"
}

/// The callback's context. C gets a pointer to it, so `@repr(C)` keeps its layout fixed, and C
/// must not use that pointer after `each` returns.
@repr(C) @derive(Copy)
struct Above { limit: f64, count: u64 }

/// C calls this for every number. `a` is the `void *ctx` that was passed to `each`.
fn count_above(x: f64, mut a: Above) {
    if x > a.limit { a.count += 1 }
}

fn above_mean(xs: [f64]) -> u64 needs { Stats } {
    let a = Above { limit: Stats.mean(xs), count: 0 }
    Stats.each(xs, count_above, mut a)
    a.count
}

/// `main` provides the C functions itself, so `Stats` isn't in its `needs`.
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    provide { Stats } {
        let xs: Vec<f64> = [2.0, 8.0, 5.0]
        std.sys.Stdio.write_out("mean ${Stats.mean(xs)}, with ${above_mean(xs)} of ${xs.len()} above it\n")?
    }
}

test "C reads the slice and calls back for each number" {
    provide { Stats } {
        assert Stats.mean([1.0, 3.0]) == 2.0
        assert above_mean([8.0, 7.0, 0.0]) == 2
        assert above_mean([]) == 0
    }
}
```

```c title="examples/c-library/stats.c"
/* A tiny C library: one plain function, and one that calls back for every number. */
#include <stddef.h>

double stats_mean(const double *xs, size_t n) {
    double total = 0;
    for (size_t i = 0; i < n; i++) total += xs[i];
    return n > 0 ? total / (double)n : 0;
}

void stats_each(const double *xs, size_t n, void (*visit)(double x, void *ctx), void *ctx) {
    for (size_t i = 0; i < n; i++) visit(xs[i], ctx);
}
```

`blood test` and `blood run` in `examples/c-library` compile `stats.c` through `common: Link { c_sources: ["stats.c"] }` and provide the C service at the root. `provide { Stats }` in `main` and the test satisfies `needs { Stats }`; helpers keep the `needs` row so tests can keep using the same binding.

A callback parameter written as `fn(f64, mut Above)` uses a Blood-generated C trampoline and only accepts a named `fn` or a closure literal. For a C function pointer stored as data (a vtable, listener table, or a pointer passed through C), use `std.ffi.CFn<fn(...) -> ...>`; `CFn.raw` and `CFn.is_null` read it, `CFn.from_raw` needs `std.Unsafe`, and a standalone `Option<CFn<F>>` crosses as a nullable function pointer. Functions that return a negative value and set `errno` should declare `fails { std.os.Errno }`, as `std.os.Libc` does: a result below zero then fails with the errno.

## Strings, slices, pointers, and buffers

The ABI shape follows the Blood type, not the source syntax alone. These are the shapes that cross to C on native targets:

| Blood declaration | C shape |
|---|---|
| `x: u8`, `i64`, `f64`, `bool` | Scalar value; `bool` crosses as 0 or 1 |
| `xs: [T]` / `mut xs: [T]` | `const T *` or `T *` plus `size_t` length |
| `@ptr xs: [T]` / `@ptr mut xs: [T]` | Flat `const T *` or `T *`, no length |
| `@ptr xs: Option<[T]>` | Flat `T *`, `NULL` for `.None` |
| `s: [T]` where `T` is a flat `@repr(C)` struct | Pointer to the element data plus length |
| `s: S` / `mut s: S` / `move s: S` for flat `@repr(C)` `S` | `const S *` / `S *` / `S` by value |
| `x: str` (read parameter on an import) | NUL-checked `const char *` |
| `s: std.ffi.CStr` | NUL-terminated `const char *` |
| `p: std.ffi.Ptr<T>` / `MutPtr<T>` | `const T *` / `T *`; `Option` is nullable |
| `n: std.ffi.CSize` | `size_t` |
| `f: fn(...)` callback, `f: std.ffi.CFn<...>` | Generated C trampoline or function pointer |

`@ptr` marks a lent `[T]`, `mut [T]`, or `Option<[T]>` whose element type is flat. It removes the length argument, which is useful for C APIs such as `memcpy` or `void fill(int32_t *out, uint32_t n)`. Without `@ptr`, the same slice passes two arguments, so the C signature must contain both the pointer and a `size_t` length. Fixed-size arrays `[T; N]` do not cross as parameters; use `[T]` or `@ptr [T]` instead.

Strings need the most care. A read-only `str` import argument is NUL-checked and passed as a `const char *`; a C function that keeps the pointer beyond the call needs a stable allocation, so use `std.ffi.CStr`. `c"..."` creates a static `CStr` with no allocation. `CStr.from_str` and `CStr.from_bytes` need `std.mem.Arena`, copy into the arena, add the NUL, and fail `std.Malformed` on an interior NUL; the copy expires when the arena scope exits. `CStr.to_str()` copies back into an owned `str` and checks UTF-8, while `CStr.len()` and `CStr.as_ptr()` read it without copying. Nullable C strings use `Option<CStr>`. The CStr example below needs `ffi: Ffi { symbols: ["strlen"] }` in its package manifest.

```blood title="src/cstring_example.blood"
extern service Strlen {
    fn strlen(p: std.ffi.CStr) -> std.ffi.CSize = "strlen"
}

pub fn byte_len(text: str) -> u64
    needs { Strlen, std.mem.Arena }
    fails { std.Malformed } {
    let c: std.ffi.CStr = std.ffi.CStr.from_str(text)?
    Strlen.strlen(c).to_u64()
}

test "CStr keeps the string NUL-terminated for the call" {
    provide { Strlen, std.mem.Arena } {
        assert byte_len("hello")? == 5
    }
}
```

Passing buffers has its own rules. Blood frees an allocation after its last use, and a C pointer does not count as a use, so a C function that holds a Blood buffer past the call can end up with a dangling pointer. Pin the buffer with a helper and `defer keep(v)` (`priv fn keep<T>(_v: T) {}`), or let the caller own the memory. The standard pattern is a size query followed by a caller buffer: call the export with an empty slice (`NULL`, `0`) to learn the required length, allocate in C, then pass a writable buffer. `(NULL, 0)` means empty, but `(NULL, n)` with `n > 0` traps. This is exactly how `words_tidy` works in `examples/c-host`.

Pointers use `std.ffi.Ptr<T>` and `std.ffi.MutPtr<T>`. `raw`, `null`, `is_null`, and `CSize.from_u64`/`to_u64` are available without `std.Unsafe`; `from_raw`, `read`, `write`, `add`, and `byte_add` need a local `std.Unsafe`, which only a package with its own `ffi` block (and its roots) can hold. A null `CStr`, `Ptr`, `MutPtr`, or struct argument traps on entry, including on wasm32; use `Option<Ptr<T>>`, `Option<MutPtr<T>>`, or `Option<CStr>` when `NULL` is valid. Scalar out-parameters written as `mut x: T` pass a non-null pointer for integers, floats, `bool`, and fieldless `@repr(uN|iN)` or `@repr(C, uN|iN)` enums. There are no mutable globals: keep state in a caller-provided `mut` struct or slice, or store it in a `std.hot` box behind an opaque `u64` handle.

`std.os.Libc` is raw C access, not part of `std.sys.Host`. `provide { std.sys.Host }` wires Fs, Stdio, Env, and the other machine services, but not `Libc`. A package that uses `std.os.Libc` needs `ffi: Ffi {}` in its manifest (the empty block is enough) and must provide `std.os.Libc` explicitly; fetched dependencies cannot get it through `allow_ffi`. Prefer `std.sys.Stdio.write_out` and a `main() -> u8` return over `std.os.print` and `std.os.exit(1)` unless you specifically need libc.

:::trap A C pointer is not an owner
Blood can free a buffer after its last Blood use even while C still holds the address. Pin a buffer with `defer keep(v)` when C uses it during the call, keep a `CStr` copy inside the `Arena` scope that created it, and never return a pointer into a Blood-owned allocation from an `@export`: fill a caller-provided buffer or return a length and let the caller allocate. A null `CStr`, `Ptr`, `MutPtr`, or struct argument traps on entry, so use `Option` types for values C may leave `NULL`.
:::

## Calling Blood from C

An exported function is a plain `pub fn` marked with `@export("c_name")`. It must be non-generic, must not declare `fails`, and its `needs` row may contain only non-`@indirect` extern services. A `[u8]` parameter becomes `(const uint8_t *, size_t)` and `mut [u8]` becomes `(uint8_t *, size_t)`. Slices cannot be returned directly: write into a caller buffer and return the required length, or pack a pointer and length into a `u64`. Only the same package's `main`, tests, or needs-free exports can call an `@export` directly; expose a plain `pub fn` for other Blood callers. `@c_fn` is the same crossing for a function C calls by name; a signal handler uses `@c_fn` with `signal_safe: true`.

The `examples/c-host` project builds a Blood library, generates a header, and links a C program against it:

```bash title="Terminal"
cd examples/c-host
blood build words --release --emit staticlib --emit-header words.h -o libwords.a
cc host.c libwords.a -pthread -ldl -o host
./host
```

```blood title="examples/c-host/package.blood"
Package {
    name: "words"
    ffi: Ffi { symbols: ["words_*", "@indirect"] }
}
```

`--emit-header` writes declarations for the package's `@export` functions and runtime hooks. It declares `blood_thread_enter`, `blood_thread_leave`, `blood_last_trap_code`, `blood_last_trap_msg`, and `blood_cdylib_last_trap`. `--rt-prefix NAME` renames those runtime hooks and hides `staticlib` internals so two Blood static libraries can link together.

```c title="examples/c-host/host.c (excerpt)"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "words.h"

/* A Blood slice is a pointer and a length. */
#define TEXT(s) (const uint8_t *)(s), strlen(s)

static void check_trap(void) {
    if (blood_last_trap_code() != 0) {
        fprintf(stderr, "%s\n", blood_last_trap_msg());
        exit(1);
    }
}

int main(void) {
    const char *text = "  the quick   brown fox ";

    /* The buffer is ours: ask for its size, then have it filled. */
    size_t size = words_tidy(TEXT(text), NULL, 0);
    check_trap();
    char *tidy = calloc(size + 1, 1);
    if (!tidy) return 1;
    words_tidy(TEXT(text), (uint8_t *)tidy, size);
    check_trap();
    printf("tidy: %s\n", tidy);
    free(tidy);
    return 0;
}
```

A trap in an exported function normally ends the call, not the whole program: the function returns zero or nothing, and the caller checks `blood_last_trap_code()` on the same thread immediately, because the next call overwrites it. A trap skips the rest of the call, including its `defer`s, and leaks heap memory it still held; some traps still end the process, such as a trap in a plain `fn` or closure that the library passed to C as a callback (exit code 101). In a callback, check the trap code before returning. The library is safe to call from any thread without calling `blood_thread_enter()`; Blood keeps per-thread state and normally frees it when the thread ends, or earlier with `blood_thread_leave()` between calls (never inside a callback). `std.tasks.PoolTasks` and `std.sync.Mutex` work inside a call.

Linking rules depend on the target and the package. `--emit cdylib` produces a shared library and links any native dependencies itself; `--emit staticlib` works only on Apple arm64 and Linux ELF (glibc and musl) targets. If the package, or a dependency with `allow_ffi: true`, sets `libs`, `lib_dirs`, `frameworks`, or `ld_flags` for the target, it cannot become a static library. On glibc older than 2.34, link with `-pthread -ldl`; a Linux library that calculates with floating-point values may also need `-lm`. `docs/targets.md` lists which targets support each output. If you link two Blood static libraries, build each with its own `--rt-prefix`; otherwise their runtime symbols collide. Two shared libraries link without prefixes, but `blood_last_trap_code()` then only reports calls from one of them.

## ABI declarations and C headers with abi.C

`@repr(C)` gives a struct the target's C layout. When the same struct crosses in both directions, derive `abi.C` on it to get a C11 declaration with layout assertions. The `abi` package is pure Blood; add `Dep { name: "abi", source: .Blood }` to `package.blood` (or run `blood pkg add abi`) in a project that uses `abi.C` or `abi.C.c_decl`.

```blood title="src/quad.blood"
@repr(C) @derive(abi.C, Copy)
pub struct Quad {
    rect: simd<f32, 4>
    color: u32
}

test "abi.C describes the C struct" {
    assert abi.C.c_decl(Option<Quad>.None).contains("struct Quad")
}
```

`abi.C.c_decl(Option<Quad>.None)` returns the C11 declaration and `_Static_assert` checks for size, alignment, and field offsets. `abi.c_header("TYPES_H", [d1, d2])` wraps several declarations in an include guard and joins them. `@derive(abi.C)` on a non-generic `fn` or `extern service` emits a companion named `C_for_<name>() -> str` that returns the C prototype for an `@export` name. `@repr(C, uN|iN)` tags payload enums with a chosen integer tag; union fields share offset 0, and writing inaccessible `priv` fields or variants requires `std.Unsafe`.

Prefer `--emit-header` for the functions and runtime hooks C calls, and use `abi.C` for shared record and enum definitions that C also compiles against. Keep the generated header and the C side in sync by building both from the same Blood source; editing one by hand drifts.

## Packages, Clang, and WebAssembly imports

A package using its own `extern service` or `@export` declares `ffi: Ffi { symbols: [...] }`. External packages that contain C need `Dep { allow_ffi: true }` or a root `Grant { via, source, allow_ffi: true }`; `allow_ffi` runs trusted native code with all of your program's rights and is not a sandbox, so read the dependency's `ffi.symbols` first. `allow_callbacks` lists each exact `@export` or `@c_fn` name a fetched package may define, and is accepted only on `.Blood` and `.Git` dependencies:

```blood title="package.blood"
Package {
    name: "counter"
    entry: "counter.main"
    deps: [
        Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] }
    ]
}
```

`blood pkg add` prints the exact `--allow-ffi`, `--allow-callback`, and `Grant` lines without editing files. With `allow_ffi`, a root `main` or test can `provide` a direct dependency's C service without a root `ffi` block, but that shortcut does not cover `std.os.Libc`, `std.Unsafe`, C functions the root declares itself, `@indirect` services, `test_deps`, or transitive dependencies; those need a root `ffi` block.

Native compilation needs Clang 16 or newer. `BLOOD_CC` selects the Clang binary or wrapper; on Linux glibc cross-builds, point it at a wrapper named `clang` or `<triple>-clang` (no `.sh` suffix) that passes the target and sysroot so Blood recognizes it for LTO, PGO, and linking. WebAssembly links need a wasm32 Clang and `wasm-ld`; on macOS, install them with `brew install llvm lld` or point `BLOOD_CC` and `BLOOD_WASM_LD` at your tools.

WebAssembly imports use the same `extern service` declaration plus `ffi.symbols`, and the package can relax the linker with `common: Link { ld_flags: ["--allow-undefined"] }` so the host provides the imports at instantiation:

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

```blood
extern service Host {
    fn host_step(data: [u8]) -> u32 = "host_step"
}
```

Build a WASI executable with `blood build app.main --target wasm32-wasip1 -o app.wasm`; for freestanding `wasm32-unknown-unknown --emit cdylib` Blood adds `--export-memory`. Allowed `ld_flags` on WebAssembly are `--allow-undefined`, `--export-memory`, and `-L<dir>`; `-pthread` and `-Wl,-rpath,<dir>` are native-only. The linker is `BLOOD_WASM_LD`. WebAssembly builds are single-threaded (`Tasks.width() == 1`, `PoolTasks` runs inline), WASI supports `std.sys.Stdio` only, and SIMD128 is on by default (`BLOOD_CPU=-mno-simd128` turns it off). Slices stay `(ptr, len)`, nullable pointers use `Option<Ptr<T>>`/`MutPtr` with `CSize`, JavaScript reads `u32` results with `>>> 0` and `u64` results as `BigInt`, and JavaScript views of `memory.buffer` must be recreated after any call that can grow memory. Scratch allocations use `blood_alloc(n, 16)` and `blood_free(p, n)`, and `__wasm_call_ctors()` runs once if exported. Traps reject re-entry, so discard the instance after a trap or escaping exception. The next lesson, [WebAssembly and browser targets](wasm-browser-targets.html), covers the module side in detail.

:::exercise Pass a slice as a flat pointer
Create a package with a C source `fill.c` that defines `void fill_i32(int32_t *out, uint32_t n)` and sets `out[i] = (int32_t)i`. Declare an `extern service` for it so Blood passes a `mut [i32]` as a flat pointer with no hidden length argument, and add a test that fills four elements and checks them. Explain why `@ptr mut` is required on the slice.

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
        assert out[0] == 0
        assert out[1] == 1
        assert out[2] == 2
        assert out[3] == 3
    }
}
```

Without `@ptr`, Blood passes a slice as two C arguments, `(int32_t *out, size_t out_len)`, which would not match `fill_i32(int32_t *out, uint32_t n)` and would shift or duplicate the length. `@ptr mut` tells Blood to pass one flat writable pointer, and the explicit `n: u32` supplies the count. A fixed array `[i32; 4]` coerces to `mut [i32]` at the call site, and `mut out` matches the `mut` binder.
:::
:::

## What comes next

Next, move from native libraries to the module boundary in [WebAssembly and browser targets](wasm-browser-targets.html). To build a complete program whose only boundary is the command line, follow [Capstone: Build a command-line app](capstone-cli.html), and for how `abi.C`, `std.os.Libc`, and C source changes affect package permissions, read [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
