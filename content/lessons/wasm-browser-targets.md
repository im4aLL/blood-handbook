WebAssembly is a first-class Blood target. You can compile a Blood module to `wasm32-unknown-unknown`, call its exports from JavaScript with the same slice ABI you use for C, or target WASI when you need standard stream input and output. The standard library itself has no browser DOM runtime: the JavaScript host owns the page, events, and rendering, and Blood owns deterministic logic, state, and buffers.

This lesson covers Blood 0.0.27's `--target` matrix, the WebAssembly toolchain requirements, building a module with exports, calling it from JavaScript, reading the repository's module size benchmark with its caveats, and the browser demo architecture used by `site/` and `pkg/ui/web`.

## Targets and the WebAssembly toolchain

`blood build`, `blood run`, and `blood profile` accept `--target` as a short name or an LLVM triple. The compiler reads every target from `TARGET_PROFILES` in `compiler/codegen/target_profile.blood`.

| Short name | Canonical LLVM triple | Outputs (`--emit`) | Status |
|---|---|---|---|
| `macos-arm64` | `aarch64-apple-darwin` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | Tested in CI (macOS 15.0 floor); release binary |
| `macos-x64` | `x86_64-apple-darwin` | `exe`, `cdylib`, `dylib`, `ir` | Cross-compile only (15.0 floor; no `staticlib`, no CI) |
| `linux-x64` | `x86_64-unknown-linux-gnu` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | Tested in CI (Ubuntu 24.04); release binary |
| `linux-arm64` | `aarch64-unknown-linux-gnu` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | Release CI (cross-built, QEMU-smoked) |
| *(triple only)* | `x86_64-unknown-linux-musl` | `exe`, `staticlib`, `ir` | Cross-compile (needs `musl-dev` or `BLOOD_MUSL_SYSROOT`) |
| *(triple only)* | `aarch64-unknown-linux-musl` | `exe`, `staticlib`, `ir` | Cross-compile (needs `musl-dev` or `BLOOD_MUSL_SYSROOT`) |
| `windows-x64` | `x86_64-pc-windows-msvc` | `exe`, `cdylib`, `dylib`, `ir` | Experimental; tested in CI |
| `windows-arm64` | `aarch64-pc-windows-msvc` | `exe`, `cdylib`, `dylib`, `ir` | Experimental, cross-compile only |
| `wasm32-unknown` | `wasm32-unknown-unknown` | `exe`, `cdylib`, `ir` | Tested in CI (`ui-preview`); needs `wasm-ld` |
| `wasm32-wasi` | `wasm32-wasip1` | `exe`, `cdylib`, `ir` | Cross-compile (no syscalls linked); needs `wasm-ld` |
| `ios-arm64` | `arm64-apple-ios17.4` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `ios-sim-arm64` | `arm64-apple-ios17.4-simulator` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `maccatalyst-arm64` | `arm64-apple-ios17.4-macabi` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `tvos-arm64` | `arm64-apple-tvos17.4` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `tvos-sim-arm64` | `arm64-apple-tvos17.4-simulator` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `visionos-arm64` | `arm64-apple-xros1.1` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `visionos-sim-arm64` | `arm64-apple-xros1.1-simulator` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `watchos-arm64` | `arm64-apple-watchos26.0` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK; 26.0+ only) |
| `watchos-sim-arm64` | `arm64-apple-watchos10.4-simulator` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `android-arm64` | `aarch64-unknown-linux-android28` | `exe`, `cdylib`, `dylib`, `ir` | Cross-compile (Android NDK API 28+, no `staticlib`) |

WebAssembly names and aliases: `wasm32` maps to `wasm32-unknown-unknown` (the `wasm32-unknown` short name), and `wasi` and `wasip1` map to `wasm32-wasip1` (the `wasm32-wasi` short name). Linux triples accept vendor tokens from `clang -dumpmachine`, `amd64`, and `arm64`. Apple versions normalize to the 15.0 floor for macOS (or the target app floor) and lower versions are refused; `MACOSX_DEPLOYMENT_TARGET` overrides macOS. Android triples default to API 28, and `N >= 28` is accepted. `staticlib` works only for arm64 Apple and Linux ELF (glibc or musl) targets; `dylib` is a hot-reload image paired with a native `--export-rt` host built by the same Blood version.

WebAssembly links (`exe` and `cdylib`, not `ir`) need a wasm32 Clang and `wasm-ld`. On macOS, install them with `brew install llvm lld`, or point `BLOOD_CC` at your wasm32 Clang and `BLOOD_WASM_LD` at `wasm-ld`. `BLOOD_CC` is the general way to select Clang for native and cross builds; Linux glibc cross-builds can use a wrapper named `clang` or `<triple>-clang` that passes the target and sysroot. WebAssembly modules are single-threaded (`Tasks.width() == 1`, and `PoolTasks` runs inline), SIMD128 is enabled by default (`BLOOD_CPU=-mno-simd128` disables it), and `std.perf.now_ns()` returns `0` because the freestanding runtime links without a clock. `wasm32-wasip1` supports `std.sys.Stdio` input and output; it does not give you the other host services.

## Compile a Blood module with exports

A WebAssembly module that exports functions needs an entry point, an `ffi` block listing the export symbols, and `@export` on each function that JavaScript will call. The entry anchors the library: a `cdylib` rooted at one function keeps only what that function can reach, so keep a small `root` export that calls every kernel once.

```blood title="package.blood"
Package {
    name: "demo"
    entry: "demo.root"
    ffi: Ffi { symbols: ["demo_*"] }
}
```

```blood title="main.blood"
/// A tiny WebAssembly module with one counting export and a keep-alive root.
namespace demo

@export("demo_count_lines")
pub fn count_lines(data: [u8]) -> u64 {
    std.bytes.count_byte(data, '\n')
}

/// Keeps `demo_count_lines` reachable when the module is linked around `root`.
@export("demo_root")
pub fn root(flag: u32) -> u32 {
    if flag == 0x44454d4fu32 {
        let one: [u8; 1] = [0u8]
        let _ = count_lines(one)
    }
    0x44454d4fu32
}

test "counts newlines" {
    assert count_lines("a\nb\n") == 2
}
```

Build the freestanding shared module with `--emit cdylib`; Blood adds `--export-memory` for this combination, and `--opt z` asks for a small module. The site build uses exactly this shape for its page and worker modules.

```bash title="Terminal"
blood build demo.root --target wasm32-unknown-unknown --emit cdylib --opt z -o demo.wasm
```

A `[u8]` parameter crosses to wasm as two arguments, `(ptr: i32, len: i32)`, and a `u64` return crosses as `i64`. The export therefore appears to JavaScript as `demo_count_lines(ptr, len)`. `@export` functions are non-generic and cannot declare `fails`; they may `needs` non-`@indirect` extern services. A module built for `wasm32-wasip1` uses `blood build app.main --target wasm32-wasip1 -o app.wasm`, produces a WASI executable instead of a freestanding library, and may call `std.sys.Stdio`; it does not provide `Host` capabilities beyond the WASI surface.

The module has no host imports unless you declare `extern service` functions. For imports, list the symbols in `ffi.symbols` and add `common: Link { ld_flags: ["--allow-undefined"] }` so the linker leaves them undefined for the host to supply; `-L<dir>`, `--export-memory`, and `BLOOD_WASM_LD` are the other linker controls described in [FFI, C ABI, and libraries](ffi-c-abi-libraries.html).

## Call the module from JavaScript

The repository's WebAssembly harness and browser host use the same calling convention: instantiate the module with no imports when it is freestanding, call `__wasm_call_ctors()` once if it exists, allocate scratch memory with `blood_alloc(length, 16)`, copy bytes into a fresh view of `memory.buffer`, call the export, read the result, and release the scratch with `blood_free(ptr, length)`.

```javascript title="call_demo.mjs"
import { readFileSync } from "node:fs";

const { module, instance } = await WebAssembly.instantiate(readFileSync("demo.wasm"), {});
if (WebAssembly.Module.imports(module).length !== 0) {
  throw new Error("demo.wasm must not import host functions");
}
const e = instance.exports;
if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
if (!(e.memory instanceof WebAssembly.Memory)) throw new Error("missing exported memory");

const data = new TextEncoder().encode("one\ntwo\nthree\n");
const ptr = e.blood_alloc(data.length, 16) >>> 0;
if (ptr === 0) throw new Error("wasm allocation failed");
new Uint8Array(e.memory.buffer, ptr, data.length).set(data);

const lines = BigInt.asUintN(64, e.demo_count_lines(ptr, data.length));
e.blood_free(ptr, data.length);
console.log(lines.toString());
```

Run it with `node call_demo.mjs`; it prints `3`. `blood_alloc(n, 16)` returns an `i32` that may look negative when the address is above `0x7fffffff`, so `>>> 0` converts it to an unsigned byte offset. A `u32` export arrives as a JavaScript number; a `u64` export arrives as a signed `BigInt`, so `BigInt.asUintN(64, value)` restores the unsigned value. `WebAssembly.Module.imports(module).length` is zero for a freestanding build, and a trap from an export rejects re-entry into framed exports, `main`, `blood_alloc`, and `blood_free`; discard the instance after any escaping trap or exception rather than retrying on it.

Memory views are tied to the current `memory.buffer`. Any call that may grow linear memory detaches older views, so create the `Uint8Array` after allocation and recreate it after a growth. Keep the buffer length in bytes; `blood_free` takes the same byte length that was allocated. The browser host in `pkg/ui/web/js/window.js` follows these rules for its plane buffers, and the benchmark harness in `bench/wasm/run.mjs` uses the same allocator fallback, refreshing views whenever it copies a fixture into the module.

## Module size and what the benchmark measures

The repository README summarizes its WebAssembly benchmark with one claim: the benchmark module is 25% to 27% smaller than the Rust version after gzip compression. The full methodology and numbers live in [`bench/wasm/README.md`](https://github.com/anomalyco/blood/blob/HEAD/bench/wasm/README.md#size).

The size table measured the same six workloads with SIMD on and no host imports:

| Build | Blood raw | Rust raw | Blood gzip | Rust gzip |
|---|---:|---:|---:|---:|
| for speed (default, `opt-level=3`) | 228,558 | 255,238 | 70,195 | 95,585 |
| for size (`--opt z`, `opt-level="z"`) | 154,361 | 200,803 | 56,040 | 74,777 |
| for size, then `wasm-opt -Oz` | 140,377 | 175,300 | 52,093 | 71,464 |

Sizes are bytes. The table was measured on 2026-12-22 with Blood 0.0.18 and Rust 1.100.1; every module returned the pinned answer for all six workloads before its size was recorded. Blood used its default overflow traps except explicit `@overflow(wrap)` helpers in harness and fold code and in the library source groups the kernels call, while Rust used a stock standard library with `lto="fat"`, `codegen-units=1`, `panic="abort"`, and stripped symbols. Gzip used `gzip -9 -n` on the exact bytes that ran. No `wasm-opt` was used in the duel; only the separately labeled row runs Binaryen 132 on both modules.

The companion `run.mjs` enforces the measurement before printing anything: fixtures match pinned SHA-256 digests, modules have zero host imports and no `name` section, both modules are different binaries, each module exports memory and all six kernels, payload checksums match `expected.tsv`, timing uses ABBA interleaving over 21 samples of at least 25 ms after 5 warmups, and 10x iterations must cost 8.5x to 11.5x time on each module so nothing was hoisted or cached. The allocator sits outside the timed region; Blood exports `blood_alloc`/`blood_free` while Rust exports its own allocator.

:::trap Size claims are workload claims
The 25% to 27% figure compares one six-workload module built with Blood 0.0.18 against one Rust build of the same workloads. The README says plainly that it compares these six workloads, not every program, and that rebuilding Rust's standard library for size could shrink the Rust side further. Speed numbers were deliberately left out of this benchmark until they are measured again. Re-measure on Blood 0.0.27 and on your own code before using a size or speed claim, and keep the compiler version, flags, target features, and `gzip` command with the numbers.
:::

## Browser demos and the UI package

`std` has no DOM, canvas, or browser event runtime. A `wasm32-unknown-unknown` module starts with no imports and only the exports you give it; the browser supplies everything outside that boundary through JavaScript. This is why the site's browser code is a JavaScript host around Blood exports rather than a Blood API for `document` or `window`.

The official site demonstrates the architecture. `site/build.sh` builds `bl_app.root` to `target/page.wasm` and `bl_worker.root` to `target/server.wasm` with `--emit cdylib --target wasm32-unknown-unknown --opt z`, then runs a native Blood site builder (`bl_site.main`) to emit the assets and worker wrapper. `site/app/main.blood` registers 13 interactive exhibits in a `Slot` enum and exports a small handle-based API: `bw_open_entry`, `bw_close`, `bw_mount`, `bw_resume`, `bw_event`, `bw_notify`, `bw_flush`, and the `bw_root` keep-alive anchor. State lives in `std.hot` boxes behind opaque `u64` handles, and JavaScript passes a writable scratch `[u8]` buffer to receive the next frame or command bytes.

```blood title="site/app/main.blood (excerpt)"
@export("bw_mount")
pub fn bw_mount(handle: u64, mut out: [u8]) -> u32 {
    let .Some(slot) = std.hot.try_box_take<Slot>(handle) else { return 0u32 }
    let (next, n) = app_mount(move slot, mut out)
    let _ = std.hot.try_box_put<Slot>(handle, move next)
    n
}
```

The JavaScript host allocates those buffers with `blood_alloc`, calls `bw_mount(handle, ptr, cap)`, reads the returned byte count, and copies or renders from `memory.buffer`. `bw_root` calls each export once on a dummy handle and byte so the cdylib retains every entry point, and `site/build.sh` wraps `server.wasm` in the same style for its worker.

For apps built with `pkg/ui`, the browser adapter is `pkg/ui/web`. Its Blood side (`surface.blood`, namespace `ui.web`) is a `Surface<Msg>` over headless `ui.Scene` and `ui.Window` and exposes frame data, accessibility projection, portal placement, and input/edit operations as growable planes. Its JavaScript side (`js/window.js`, `js/host.js`, `js/render.js`, `js/editor.js`, `js/trap.js`) loads the Wasm module, expects zero host imports, calls `__wasm_call_ctors()` when present, opens a surface, grows and frees plane buffers through `blood_alloc`/`blood_free`, reads the `read_surface_*` exports, and renders to a canvas with a DOM accessibility mirror. The `ui.web` package itself is pure Blood with no capabilities and depends on `ui`, `ui.authority`, `ui.doc`, and `abi`; browser apps use `ui.web` separately from the native `ui` package, whose desktop backend needs platform GPU and C toolchain dependencies. If you are building a canvas or DOM demo without `pkg/ui`, your JavaScript host owns rendering and event wiring, and your Blood module owns state and computation behind `@export` functions like `demo_count_lines`.

:::exercise Export a byte-sum kernel and call it from JavaScript
Create a package `sum` with entry `sum.root` and `ffi: Ffi { symbols: ["sum_*"] }`. Export `sum_bytes(data: [u8]) -> u32`, add a root keep-alive export, write a test that asserts the sum of `"abcd"` is 394, then build for `wasm32-unknown-unknown` and call it from Node with `blood_alloc` and `blood_free`. Explain why a `u64` return needs `BigInt.asUintN(64, value)` in JavaScript.

:::answer
```blood title="package.blood"
Package {
    name: "sum"
    entry: "sum.root"
    ffi: Ffi { symbols: ["sum_*"] }
}
```

```blood title="main.blood"
namespace sum

@export("sum_sum_bytes")
pub fn sum_bytes(data: [u8]) -> u32 {
    let total: u32 = 0
    for b in data {
        total = total.wrapping_add(b.to_u32())
    }
    total
}

@export("sum_root")
pub fn root(flag: u32) -> u32 {
    if flag == 1u32 {
        let one: [u8; 1] = [0u8]
        let _ = sum_bytes(one)
    }
    1u32
}

test "sums byte values" {
    assert sum_bytes("abcd") == 394
}
```

```bash title="Terminal"
blood build sum.root --target wasm32-unknown-unknown --emit cdylib -o sum.wasm
```

```javascript title="call_sum.mjs"
import { readFileSync } from "node:fs";

const { instance } = await WebAssembly.instantiate(readFileSync("sum.wasm"), {});
const e = instance.exports;
if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();
const data = new TextEncoder().encode("abcd");
const ptr = e.blood_alloc(data.length, 16) >>> 0;
if (ptr === 0) throw new Error("wasm allocation failed");
new Uint8Array(e.memory.buffer, ptr, data.length).set(data);
const total = e.sum_sum_bytes(ptr, data.length);
e.blood_free(ptr, data.length);
console.log(total);
```

`a`, `b`, `c`, and `d` are 97, 98, 99, and 100, so the sum is 394. A `u32` return crosses into JavaScript as a number. A `u64` return crosses as an `i64`, which JavaScript represents as a signed `BigInt`; `BigInt.asUintN(64, value)` converts negative signed values back into the unsigned range. The view is created after `blood_alloc` so it observes the current `memory.buffer`, and `blood_free` receives the same byte length.
:::
:::

## What comes next

Next, build a complete browser visualization in [Capstone: Run Blood in the browser with WebAssembly](capstone-wasm-browser.html). For the native side of the same boundary, read [FFI, C ABI, and libraries](ffi-c-abi-libraries.html), and for measuring module size and speed on your own code, read [Performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html).
