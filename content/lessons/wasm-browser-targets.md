Blood compiles to `wasm32-unknown-unknown` (freestanding libraries) and `wasm32-wasip1` (WASI executables). JavaScript owns the DOM and events; Blood owns state, buffers, and deterministic logic.

## Targets and toolchain

`--target` accepts a short name or LLVM triple (from `TARGET_PROFILES` in `compiler/codegen/target_profile.blood`):

| Short name | Canonical LLVM triple | Outputs (`--emit`) | Status |
|---|---|---|---|
| `macos-arm64` | `aarch64-apple-darwin` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | CI (macOS 15.0 floor) |
| `macos-x64` | `x86_64-apple-darwin` | `exe`, `cdylib`, `dylib`, `ir` | Cross-compile only |
| `linux-x64` | `x86_64-unknown-linux-gnu` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | CI (Ubuntu 24.04) |
| `linux-arm64` | `aarch64-unknown-linux-gnu` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | Release CI (QEMU-smoked) |
| *(triple only)* | `x86_64-unknown-linux-musl` / `aarch64-unknown-linux-musl` | `exe`, `staticlib`, `ir` | Cross-compile (`musl-dev` / `BLOOD_MUSL_SYSROOT`) |
| `windows-x64` / `windows-arm64` | `x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc` | `exe`, `cdylib`, `dylib`, `ir` | Experimental |
| `wasm32-unknown` | `wasm32-unknown-unknown` | `exe`, `cdylib`, `ir` | CI (`ui-preview`); needs `wasm-ld` |
| `wasm32-wasi` | `wasm32-wasip1` | `exe`, `cdylib`, `ir` | Cross-compile (`Stdio` only); needs `wasm-ld` |
| Apple mobile/TV/vision/watch | `arm64-apple-{ios,tvos,xros,watchos}...` | `staticlib`, `ir` | Cross-compile on macOS (Xcode SDK) |
| `android-arm64` | `aarch64-unknown-linux-android28` | `exe`, `cdylib`, `dylib`, `ir` | Cross-compile (NDK API 28+) |

- Aliases: `wasm32` -> `wasm32-unknown-unknown`; `wasi` / `wasip1` -> `wasm32-wasip1`. `MACOSX_DEPLOYMENT_TARGET` overrides macOS floor (15.0+).
- Wasm linking needs wasm32 Clang + `wasm-ld` (`brew install llvm lld` on macOS, or `BLOOD_CC` / `BLOOD_WASM_LD`).
- Single-threaded (`Tasks.width() == 1`, `PoolTasks` runs inline), SIMD128 on by default (`BLOOD_CPU=-mno-simd128` disables it), `std.perf.now_ns()` returns `0`.

## Compile a module with exports

```blood title="package.blood"
Package {
    name: "demo"
    entry: "demo.root"
    ffi: Ffi { symbols: ["demo_*"] }
}
```

```blood title="main.blood"
@export("demo_count_lines")
pub fn count_lines(data: [u8]) -> u64 {
    std.bytes.count_byte(data, '\n')
}

@export("demo_root")
pub fn root(flag: u32) -> u32 {
    if flag == 0x44454d4fu32 {
        let one: [u8; 1] = [0u8]
        let _ = count_lines(one) // keeps demo_count_lines reachable
    }
    0x44454d4fu32
}
```

```bash title="Terminal"
blood build demo.root --target wasm32-unknown-unknown --emit cdylib --opt z -o demo.wasm
blood build app.main --target wasm32-wasip1 -o app.wasm
```

- A `[u8]` parameter crosses as `(ptr: i32, len: i32)`; a `u64` return crosses as `i64`.
- `@export` functions are non-generic, cannot `fail`, and may only `needs` non-`@indirect` extern services.
- For host imports, list symbols in `ffi.symbols` and add `ld_flags: ["--allow-undefined"]` (see [FFI, C ABI, and libraries](ffi-c-abi-libraries.html)).

## Call the module from JavaScript

```javascript title="call_demo.mjs"
import { readFileSync } from "node:fs";

const { instance } = await WebAssembly.instantiate(readFileSync("demo.wasm"), {});
const e = instance.exports;
if (typeof e.__wasm_call_ctors === "function") e.__wasm_call_ctors();

const data = new TextEncoder().encode("one\ntwo\nthree\n");
const ptr = e.blood_alloc(data.length, 16) >>> 0; // unsigned byte offset
new Uint8Array(e.memory.buffer, ptr, data.length).set(data);
const lines = BigInt.asUintN(64, e.demo_count_lines(ptr, data.length));
e.blood_free(ptr, data.length);
console.log(lines.toString()); // 3
```

- Use `>>> 0` for `u32`/pointers and `BigInt.asUintN(64, v)` for `u64`.
- Recreate `Uint8Array(e.memory.buffer, ...)` after any call that may grow memory.
- Discard the instance after any trap; traps reject re-entry into exports, `main`, `blood_alloc`, and `blood_free`.

## Module size benchmark

From [`bench/wasm/README.md`](https://github.com/anomalyco/blood/blob/HEAD/bench/wasm/README.md#size) (six workloads, SIMD on, zero host imports, `gzip -9 -n`, bytes):

| Build | Blood raw | Rust raw | Blood gzip | Rust gzip |
|---|---:|---:|---:|---:|
| speed (`opt-level=3`) | 228,558 | 255,238 | 70,195 | 95,585 |
| size (`--opt z` / `opt-level="z"`) | 154,361 | 200,803 | 56,040 | 74,777 |
| size + `wasm-opt -Oz` | 140,377 | 175,300 | 52,093 | 71,464 |

Measured 2026-12-22 with Blood 0.0.18 and Rust 1.100.1 (`lto="fat"`, `codegen-units=1`, `panic="abort"`). `bench/wasm/run.mjs` enforces SHA-256 fixtures, zero imports, matching checksums, ABBA interleaving (21 samples after 5 warmups), and 8.5x-11.5x linear scaling for 10x iterations.

:::trap Size claims are workload claims
The 25%-27% smaller gzip figure applies to those six workloads on Blood 0.0.18 vs stock Rust 1.100.1. Re-measure on Blood 0.0.27 and your own code before quoting numbers.
:::

## Browser demos and pkg/ui/web

`std` has no DOM or canvas runtime. Both `site/` (`bl_app.root` -> `page.wasm`, `bl_worker.root` -> `server.wasm`) and `pkg/ui/web` keep state in `std.hot` boxes behind opaque `u64` handles and write frames into JS-allocated `[u8]` buffers:

```blood title="site/app/main.blood (excerpt)"
@export("bw_mount")
pub fn bw_mount(handle: u64, mut out: [u8]) -> u32 {
    let .Some(slot) = std.hot.try_box_take<Slot>(handle) else { return 0u32 }
    let (next, n) = app_mount(move slot, mut out)
    let _ = std.hot.try_box_put<Slot>(handle, move next)
    n
}
```

`ui.web` is pure Blood wrapping headless `ui.Scene`/`ui.Window`; its JS host (`pkg/ui/web/js/window.js`, `host.js`, `render.js`, `editor.js`, `trap.js`) manages `blood_alloc`/`blood_free` planes and renders canvas + DOM accessibility mirrors.

:::exercise Export a byte-sum kernel and call it from JavaScript
Create package `sum` (`entry: "sum.root"`, `ffi: Ffi { symbols: ["sum_*"] }`), export `sum_sum_bytes(data: [u8]) -> u32` and `sum_root`, test `"abcd"` == 394, compile to `wasm32-unknown-unknown`, and call it from Node.

:::answer
```blood title="main.blood"
namespace sum

@export("sum_sum_bytes")
pub fn sum_bytes(data: [u8]) -> u32 {
    let total: u32 = 0
    for b in data { total = total.wrapping_add(b.to_u32()) }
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

test "sums byte values" { assert sum_bytes("abcd") == 394 }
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
new Uint8Array(e.memory.buffer, ptr, data.length).set(data);
console.log(e.sum_sum_bytes(ptr, data.length)); // 394
e.blood_free(ptr, data.length);
```
`u32` arrives as a JS number; `u64` arrives as a signed `BigInt`, so use `BigInt.asUintN(64, v)`.
:::
:::

## What comes next

Build a full browser demo in [Capstone: Run Blood in the browser with WebAssembly](capstone-wasm-browser.html), or continue to [FFI, C ABI, and libraries](ffi-c-abi-libraries.html) and [Performance: benchmarks, profiling, and SIMD](performance-bench-profiling.html).
