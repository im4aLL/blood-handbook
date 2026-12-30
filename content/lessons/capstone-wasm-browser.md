This capstone compiles a Blood module to freestanding WebAssembly and drives a canvas animation from plain JavaScript with no bundler, no npm packages, and no host imports. You will define exported functions, cross the wasm C ABI with typed slices, load the module in the browser, measure its raw and gzip size, and debug the cases where normal Blood habits such as `dbg` or `std.sys.Clock.Live` stop working.

The wiring here follows verified repository sources: `docs/targets.md`, the WebAssembly section of `docs/guide/ffi.md`, the benchmarks in `bench/wasm` (manifest, `@export` kernels, ABI notes, and JavaScript loader), and the build commands in `site/build.sh`. The Blood demo module is derived line by line from those patterns; the exact byte sizes you get will differ from the recorded benchmarks, so measure your own build.

## Choose a WebAssembly target

Blood supports two WebAssembly targets, and they serve different jobs.

| Short name | LLVM triple | Outputs | Use |
| --- | --- | --- | --- |
| `wasm32-unknown` | `wasm32-unknown-unknown` | `exe`, `cdylib`, `ir` | Browser and freestanding hosts; `--emit cdylib` adds `--export-memory`, and the module has zero host imports by default |
| `wasm32-wasi` | `wasm32-wasip1` | `exe`, `cdylib`, `ir` | WASI hosts with `std.sys.Stdio`; cross-compile, no syscalls linked |

`wasm32` maps to `wasm32-unknown-unknown`; `wasi` and `wasip1` map to `wasm32-wasip1`. Both need `wasm-ld`: WebAssembly links (`exe` and `cdylib`, not `ir`) require the `wasm32` Clang and `wasm-ld`. On macOS install them with `brew install llvm lld` or point `BLOOD_CC` and `BLOOD_WASM_LD` at your toolchain. The benchmark README records its own requirement as the compiler plus `clang-23` and `wasm-ld`.

On both targets tasks run inline on one thread (`Tasks.width() == 1`, `PoolTasks` inline), and SIMD128 is on by default (`BLOOD_CPU=-mno-simd128` turns it off). Freestanding `wasm32-unknown-unknown` has no clock: `std.sys.Clock.Live` fails to link on `__wasi_clock_time_get`, and `std.sys.Random.Live` has the same problem. Pure computation, byte buffers, `std.json`, `std.hash`, `std.crypto`, and the pure-Blood first-party packages work without host services. If you need time or randomness, import them from JavaScript as an `extern service` and provide your own layer over it, as `std/sys.blood` describes.

## Write the module

Create a package with one pure module. The particle state is interleaved `x, y, vx, vy` as `f32` values in normalized coordinates, so JavaScript only has to scale by the canvas size.

```bash title="Terminal"
blood new particles
cd particles
```

```blood title="package.blood"
Package {
    name: "particles"
    src: "src"
    entry: "particles.root"
    caps: []
    ffi: Ffi { symbols: ["particle_*"] }
}
```

```blood title="src/main.blood"
namespace particles

const STRIDE: u64 = 4u64

@overflow(wrap)
fn reset_inner(mut state: [f32], seed: u32) -> u32 {
    let n: u64 = state.len / STRIDE
    let x: u64 = seed.to_u64() | 1u64
    for i in 0..n {
        x = x ^ (x << 13u64)
        x = x ^ (x >> 7u64)
        x = x ^ (x << 17u64)
        let r1: f64 = (x & 0xffffu64).to_f64() / 65535.0
        let r2: f64 = ((x >> 16u64) & 0xffffu64).to_f64() / 65535.0
        let angle: f32 = (r1 * 6.283_185).to_f32()
        let speed: f32 = (0.04 + r2 * 0.12).to_f32()
        let base: u64 = i * STRIDE
        state[base] = (0.25 + r2 * 0.5).to_f32()
        state[base + 1u64] = (0.25 + r1 * 0.5).to_f32()
        state[base + 2u64] = std.f32.cos(angle) * speed
        state[base + 3u64] = std.f32.sin(angle) * speed
    }
    n.to_u32()
}

@overflow(wrap)
fn step_inner(mut state: [f32], dt: f32) -> u32 {
    let n: u64 = state.len / STRIDE
    for i in 0..n {
        let b: u64 = i * STRIDE
        let x: f32 = state[b] + state[b + 2u64] * dt
        let y: f32 = state[b + 1u64] + state[b + 3u64] * dt
        let vx: f32 = state[b + 2u64]
        let vy: f32 = state[b + 3u64]
        if x < 0.0 {
            state[b] = x + 1.0
            state[b + 2u64] = -vx
        } else if x > 1.0 {
            state[b] = x - 1.0
            state[b + 2u64] = -vx
        } else {
            state[b] = x
        }
        if y < 0.0 {
            state[b + 1u64] = y + 1.0
            state[b + 3u64] = -vy
        } else if y > 1.0 {
            state[b + 1u64] = y - 1.0
            state[b + 3u64] = -vy
        } else {
            state[b + 1u64] = y
        }
    }
    n.to_u32()
}

@export("particle_reset")
pub fn particle_reset(mut state: [f32], seed: u32) -> u32 {
    reset_inner(mut state, seed)
}

@export("particle_step")
pub fn particle_step(mut state: [f32], dt: f32) -> u32 {
    step_inner(mut state, dt)
}

@export("particle_root")
pub fn root(flag: u32) -> u32 {
    if flag == 0x5041_5254u32 {
        let buf: [f32; 8] = [0.0; 8]
        let _ = particle_reset(mut buf, 1u32)
        let _ = particle_step(mut buf, 0.016)
    }
    0x5041_5254u32
}

test "reset fills particles and step keeps the count" {
    let buf: [f32; 8] = [0.0; 8]
    assert particle_reset(mut buf, 7u32) == 2u32
    assert buf[0] > 0.0 && buf[0] < 1.0
    assert buf[1] > 0.0 && buf[1] < 1.0
    let _ = particle_step(mut buf, 0.016)
    assert buf[0] > 0.0 && buf[1] > 0.0
}
```

Several rules from `docs/guide/ffi.md` shape this file. `@export("name")` functions must be non-generic, must not `fails`, and may `needs` only non-`@indirect` extern services; these are needs-free, so they are pure exports. A `[T]` slice crosses the wasm C ABI as `(ptr, size_t)`, and a `mut [T]` is the same pair with exclusive access. `[f32]` therefore arrives as a pointer to the first `f32` plus a length in elements, not bytes. The return type `u32` becomes a wasm `i32` in JavaScript, and any `u64` return would arrive as a signed BigInt that you normalize with `BigInt.asUintN(64, value)`.

Arithmetic overflow traps by default. `@overflow(wrap)` on the helpers gives wrapping shifts and additions, matching the unchecked arithmetic a rendering kernel wants. Keep the exported wrappers thin and let the helpers carry the attribute, as `bench/wasm/blood/bench.blood` does.

The `root` export is the keep-alive anchor. A cdylib rooted at one function closes only over what that function calls, so reference every export from the root or the linker may drop it. The benchmark uses the same pattern with a tag value `0x424c_4431`; the `0x5041_5254` tag here is `"PART"` and lets a host check that the module is alive. `Ffi { symbols: ["particle_*"] }` admits the exported symbols; wildcard patterns are allowed in the manifest.

Run `blood check` and `blood test` on the host first. The test exercises the same functions natively, so the math is verified before wasm enters the picture.

## Build the WebAssembly module

Build a stripped cdylib for the browser target. The `--opt z` flag optimizes for size; omit it or use the default for speed.

```bash title="Terminal"
blood check
blood test
blood build particles.root -o dist/particles.wasm --emit cdylib --target wasm32-unknown-unknown --opt z
```

The `--emit cdylib` form is the one used by `site/build.sh`, which builds the site's page, worker, and animation modules with `blood build bl_app.root -o target/page.wasm --emit cdylib --target wasm32-unknown-unknown --opt z` and sets `BLOOD_CALLS=off`. The benchmark README uses the equivalent `--cdylib` spelled as a flag. `docs/guide/ffi.md` notes that `wasm32-unknown-unknown --emit cdylib` adds `--export-memory` and defaults to zero imports; `ld_flags` such as `--allow-undefined` are only needed when you add your own `extern service`.

To inspect generated LLVM IR without linking, use `--emit ir`; that path does not need `wasm-ld`. To keep symbols and source lines for debugging, add `--symbols`, but expect a larger module and a `name` custom section. The benchmark explicitly asserts that its modules have no `name` section.

## Load it in the browser

Put the module next to an HTML page and a small module script. `WebAssembly.Module.imports(module).length === 0` is a useful assertion because this module should need no imports at all, so `new WebAssembly.Instance(module, {})` is enough.

```html title="dist/index.html"
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Particles</title>
  <style>
    html, body { height: 100%; margin: 0; background: #0e0f12; }
    canvas { display: block; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <canvas id="stage" width="800" height="500"></canvas>
  <script type="module" src="./app.js"></script>
</body>
</html>
```

```javascript title="dist/app.js"
const COUNT = 600;
const STRIDE = 4;
const BYTES = COUNT * STRIDE * 4;

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");

const response = await fetch("./particles.wasm");
if (!response.ok) throw new Error(`fetch failed: ${response.status}`);
const moduleBytes = await response.arrayBuffer();
if (!WebAssembly.validate(moduleBytes)) throw new Error("invalid wasm module");

const module = new WebAssembly.Module(moduleBytes);
if (WebAssembly.Module.imports(module).length !== 0) {
  throw new Error("unexpected host imports");
}
const instance = new WebAssembly.Instance(module, {});
const ex = instance.exports;
if (typeof ex.__wasm_call_ctors === "function") ex.__wasm_call_ctors();

const ptr = ex.blood_alloc(BYTES, 16) >>> 0;
if (ptr === 0) throw new Error("blood_alloc failed");

// A [f32] parameter crosses as (ptr, element_count), not bytes.
const len = COUNT * STRIDE;
ex.particle_reset(ptr, len, 7);
```

The runtime exports `blood_alloc(len, align)` and `blood_free(ptr, len)` for scratch buffers; the benchmark's loader chooses the module's allocator dynamically because Rust exports a different name. Refresh views on `memory.grow`: a `Float32Array` created from `ex.memory.buffer` becomes detached when the buffer grows, so check the buffer identity before reading. Continue the same `dist/app.js` file with the render loop:

```javascript title="dist/app.js"
let view = new Float32Array(ex.memory.buffer, ptr, len);

function particles() {
  if (view.buffer !== ex.memory.buffer) {
    view = new Float32Array(ex.memory.buffer, ptr, len);
  }
  return view;
}

let last = performance.now();

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  const count = ex.particle_step(ptr, len, dt) >>> 0;
  const data = particles();

  ctx.fillStyle = "#0e0f12";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#7cc4ff";
  for (let i = 0; i < count; i++) {
    const b = i * STRIDE;
    const x = data[b] * canvas.width;
    const y = data[b + 1] * canvas.height;
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
```

The `(ptr, len)` convention is the whole bridge. `blood_alloc(600 * 4 * 4, 16)` reserves 9,600 bytes. `particle_reset(ptr, 2400, 7)` writes 600 particles, and `particle_step(ptr, 2400, dt)` updates them in place. JavaScript reads the same memory as a `Float32Array` of 2,400 values. If you prefer DOM output to canvas, expose a scalar export such as total kinetic energy and write it into an element with `textContent`; the data crosses as an ordinary JavaScript number for `f32` and as a BigInt for `u64`. For larger point clouds, the same `Float32Array` views can feed a WebGL2 vertex buffer; the wasm side does not change.

Serve the folder over HTTP, because module scripts and `fetch` do not work reliably from `file://`:

```bash title="Terminal"
python3 -m http.server 8000 --directory dist
```

Open `http://localhost:8000/` and you should see particles drifting and wrapping at the canvas edges. If the page is blank, open the browser console: the explicit validation, import-count, and `blood_alloc` checks print a specific error before the loop starts.

### Measure module size

Measure the exact bytes you ship, both raw and gzip. This is the same method the benchmark uses with `gzip -9 -n`.

```bash title="Terminal"
wc -c dist/particles.wasm
gzip -9 -n -c dist/particles.wasm | wc -c
```

Compare the default optimization with `--opt z`:

```bash title="Terminal"
blood build particles.root -o dist/particles-fast.wasm --emit cdylib --target wasm32-unknown-unknown
blood build particles.root -o dist/particles-small.wasm --emit cdylib --target wasm32-unknown-unknown --opt z
wc -c dist/particles-fast.wasm dist/particles-small.wasm
gzip -9 -n -c dist/particles-small.wasm | wc -c
```

For calibration, the `bench/wasm/README.md` size ledger measured six real workloads with Blood 0.0.18 on 2026-12-22: the speed build was 228,558 bytes raw and 70,195 bytes gzip; `--opt z` was 154,361 raw and 56,040 gzip; running Binaryen `wasm-opt -Oz` on top gave 140,377 raw and 52,093 gzip. Those are benchmark numbers for a much larger module and an older compiler, not a promise for this demo; always report the version and machine with your own measurements. The benchmark also notes it uses `gzip -9 -n` for both sides and no `wasm-opt` in its timed comparison. If you do post-process with `wasm-opt`, the benchmark's invocation enables SIMD, bulk memory, nontrapping float-to-int, sign extension, mutable globals, multivalue, and reference types.

:::tip Keep the module small
Keep `@export` roots narrow, avoid unused dependencies, and do not pull in `std.sys.Host` or any native FFI package. `Ffi { symbols: ["particle_*"] }` scopes exports to the prefix you name. Strip by omitting `--symbols`; the benchmark even checks that no `name` custom section is present. Optimize for size with `--opt z` only when the size win matters more than peak speed.
:::

## Debug and harden wasm builds

`dbg(expr)` returns `expr` and prints to stderr only in a `--dev` or `--symbols` build; it is silent on Wasm, in release builds, in `--emit ir` even with `--dev`, and in any `blood build` without `--dev`. So a `dbg` call inside a wasm module tells you nothing in the browser. Return the value you want to inspect or write it into the buffer JavaScript already holds, and read it there.

Traps are not recoverable exceptions. A trap prints nothing useful to the page and exits the call. After a trap, the module's exported functions, `main`, `blood_alloc`, and `blood_free` reject re-entry, so discard the `WebAssembly.Instance` and reload the module rather than retrying a half-dead instance. `docs/guide/ffi.md` adds that there is no Wasm exception handling, so a throw from an imported host function stays unlatched. Guard untrusted numbers with checked operations and explicit bounds checks before they can trap.

Several platform facts save time. `wasm32-unknown-unknown` has no clock or system randomness unless you import them; WASI is the target with standard streams. Threads are not available: task pools run inline with width one. SIMD128 is enabled by default. Deep recursion can exhaust the wasm stack; the resolver regression in `bench/wasm/resolver-probe` exists because an old 64 KiB default stack trapped a roughly 71 KiB resolver call chain, and current builds use an explicit 1 MiB stack. The compiler accepts `--wasm-stack-size` with a wasm target to set the stack budget when your module needs more. Check `WebAssembly.Module.imports` and `WebAssembly.Module.exports` in the browser console when an export seems missing, and remember that `blood_alloc` returns a pointer you must convert with `>>> 0`.

:::trap Browser API does not import Blood
`@export` is the documented mechanism for exposing Blood functions to host JavaScript, and `extern service` is the documented mechanism for calling JavaScript from Blood. There is no automatic binding generator here; `wasm-bindgen` is not part of the toolchain, and the benchmark instantiates with `new WebAssembly.Instance(mod, {})` and zero imports. Plan the ABI yourself: scalar arguments, `(ptr, length)` slices, and returned scalars or BigInts.
:::

:::exercise Expose kinetic energy to the page
Add an exported `particle_energy(state: [f32]) -> f32` that sums `vx * vx + vy * vy` across particles. Reference it from the `root` anchor so the linker keeps it, then call it from JavaScript every few frames and show the number in a DOM element.

:::answer
Add the export to the Blood module and call it from both the keep-alive anchor and a test:

```blood
@export("particle_energy")
pub fn particle_energy(state: [f32]) -> f32 {
    let n: u64 = state.len / STRIDE
    let total: f32 = 0.0
    for i in 0..n {
        let b: u64 = i * STRIDE
        let vx: f32 = state[b + 2u64]
        let vy: f32 = state[b + 3u64]
        total += vx * vx + vy * vy
    }
    total
}

// In root, inside the tag check:
let _ = particle_energy(buf);

// In the test:
assert particle_energy(buf) > 0.0
```

In JavaScript, `f32` crosses as a number, so no `>>> 0` is needed. Add `<p id="energy"></p>` to the page and update it inside `frame`:

```javascript
const energyEl = document.getElementById("energy");

function frame(now) {
  // ... existing dt and particle_step code ...
  energyEl.textContent = ex.particle_energy(ptr, len).toFixed(3);
  // ... existing drawing code ...
}
```
:::

:::
## What comes next

You have a size-measured Blood module running in the browser with a JS canvas loop and a documented ABI. Read [WebAssembly and browser targets](wasm-browser-targets.html) for the broader target matrix, then [FFI, C ABI, and libraries](ffi-c-abi-libraries.html) when you need to import JavaScript functions or build a native library from the same code. For the package and manifest rules behind `caps: []` and `ffi: Ffi { symbols: ... }`, see [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html), and for the desktop and terminal draw-and-update counterpart, see [Capstone: Build a native UI and terminal app](capstone-native-ui.html).
