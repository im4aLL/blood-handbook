Compile a Blood module to freestanding WebAssembly and drive a canvas animation from plain JavaScript with zero host imports and no bundler.

## 1. Choose a WebAssembly target

| Short name | LLVM triple | Outputs | Notes |
|---|---|---|---|
| `wasm32-unknown` | `wasm32-unknown-unknown` | `exe`, `cdylib`, `ir` | Browser/freestanding; `--emit cdylib` adds `--export-memory`, zero imports by default |
| `wasm32-wasi` | `wasm32-wasip1` | `exe`, `cdylib`, `ir` | WASI hosts with `std.sys.Stdio`; no syscalls linked |

Linking requires `wasm32` Clang and `wasm-ld` (on macOS: `brew install llvm lld`, or set `BLOOD_CC` / `BLOOD_WASM_LD`). Tasks run inline (`Tasks.width() == 1`); SIMD128 is on by default (`BLOOD_CPU=-mno-simd128` disables). `std.sys.Clock.Live` and `Random.Live` fail to link on `wasm32-unknown-unknown` (`__wasi_clock_time_get`); import them via `extern service` if needed.

## 2. Create the package and helpers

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

State is interleaved `[x, y, vx, vy]` `f32` values. `@overflow(wrap)` disables overflow traps in the math helpers.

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
        if x < 0.0 { state[b] = x + 1.0; state[b + 2u64] = -vx }
        else if x > 1.0 { state[b] = x - 1.0; state[b + 2u64] = -vx }
        else { state[b] = x }
        if y < 0.0 { state[b + 1u64] = y + 1.0; state[b + 3u64] = -vy }
        else if y > 1.0 { state[b + 1u64] = y - 1.0; state[b + 3u64] = -vy }
        else { state[b + 1u64] = y }
    }
    n.to_u32()
}
```

## 3. Export the ABI and keep-alive root

`@export` functions must be non-generic, non-failing, and use only non-`@indirect` extern services. `[T]` crosses as `(ptr, element_count)`. `root` references every export so the linker keeps them alive.

```blood title="src/main.blood"
@export("particle_reset")
pub fn particle_reset(mut state: [f32], seed: u32) -> u32 { reset_inner(mut state, seed) }

@export("particle_step")
pub fn particle_step(mut state: [f32], dt: f32) -> u32 { step_inner(mut state, dt) }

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
    assert buf[0] > 0.0 && buf[0] < 1.0 && buf[1] > 0.0 && buf[1] < 1.0
    let _ = particle_step(mut buf, 0.016)
    assert buf[0] > 0.0 && buf[1] > 0.0
}
```

## 4. Build and verify size

```bash title="Terminal"
blood check && blood test
blood build particles.root -o dist/particles.wasm --emit cdylib --target wasm32-unknown-unknown --opt z
wc -c dist/particles.wasm
gzip -9 -n -c dist/particles.wasm | wc -c
```

Omit `--opt z` for speed builds; use `--emit ir` to inspect LLVM IR without `wasm-ld`; add `--symbols` only when debugging (adds a `name` custom section).

:::tip Keep the module small
Keep `@export` roots narrow, avoid `std.sys.Host` and native FFI packages, omit `--symbols`, and pass `--opt z` when size matters more than peak speed.
:::

## 5. Load and animate in JavaScript

```html title="dist/index.html"
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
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

Instantiate the module, verify zero imports, and allocate scratch memory with `blood_alloc(bytes, align)`:

```javascript title="dist/app.js"
const COUNT = 600, STRIDE = 4, LEN = COUNT * STRIDE, BYTES = LEN * 4;
const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");

const bytes = await (await fetch("./particles.wasm")).arrayBuffer();
if (!WebAssembly.validate(bytes)) throw new Error("invalid wasm module");
const mod = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(mod).length !== 0) throw new Error("unexpected host imports");

const ex = new WebAssembly.Instance(mod, {}).exports;
if (typeof ex.__wasm_call_ctors === "function") ex.__wasm_call_ctors();

const ptr = ex.blood_alloc(BYTES, 16) >>> 0;
if (ptr === 0) throw new Error("blood_alloc failed");
ex.particle_reset(ptr, LEN, 7);
```

Refresh the `Float32Array` view whenever `memory.grow` detaches `ex.memory.buffer`:

```javascript title="dist/app.js"
let view = new Float32Array(ex.memory.buffer, ptr, LEN);
const particles = () => (view.buffer === ex.memory.buffer ? view : (view = new Float32Array(ex.memory.buffer, ptr, LEN)));

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const count = ex.particle_step(ptr, LEN, dt) >>> 0;
  const data = particles();
  ctx.fillStyle = "#0e0f12";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#7cc4ff";
  for (let i = 0; i < count; i++) {
    const b = i * STRIDE;
    ctx.beginPath();
    ctx.arc(data[b] * canvas.width, data[b + 1] * canvas.height, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

```bash title="Terminal"
python3 -m http.server 8000 --directory dist
```

## 6. Debugging and hardening

- `dbg(expr)` is silent on Wasm and release builds; return values or write them to shared memory instead.
- A trap permanently poisons the `WebAssembly.Instance`; discard and reload on trap. Use checked ops to prevent traps.
- Default stack is 1 MiB; pass `--wasm-stack-size` if recursion needs more. Convert `blood_alloc` pointers with `>>> 0`, and `u64` returns with `BigInt.asUintN(64, v)`.

:::trap Browser API does not import Blood
There is no `wasm-bindgen` here: expose Blood with `@export` and call JS with `extern service`, passing scalars and `(ptr, len)` slices.
:::

:::exercise Expose kinetic energy to the page
Add `@export("particle_energy") pub fn particle_energy(state: [f32]) -> f32` summing `vx * vx + vy * vy`, reference it from `root`, and display it in a DOM element.

:::answer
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
// In root: let _ = particle_energy(buf)
```

```javascript
document.getElementById("energy").textContent = ex.particle_energy(ptr, LEN).toFixed(3);
```
:::
:::

## What comes next

Read [WebAssembly and browser targets](wasm-browser-targets.html), [FFI, C ABI, and libraries](ffi-c-abi-libraries.html), [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html), or [Capstone: Build a native UI and terminal app](capstone-native-ui.html).
