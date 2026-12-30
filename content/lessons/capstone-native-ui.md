This capstone builds two interfaces over the same small notes state: a native desktop window with `pkg/ui` and a terminal app with `pkg/tui`. Both are driven by a message enum, a state struct, a `draw` function, and an update function, which makes the state machine easy to test without a window or a terminal.

Blood ships three related UI layers. `pkg/ui` draws native windows on the GPU with layout, text, controls, keyboard, and screen reader support. `pkg/tui` is a retained-frame terminal toolkit with integer cell layout, focus, and widgets, built on `pkg/terminal` and `pkg/ui/tokens`. `pkg/terminal` is the cell grid, diff encoder, input decoder, and synchronous host underneath. Start with `ui.app.run` for a desktop app and `tui.run` for a terminal app; drop to `ui.Scene` or `terminal.Screen` when you need frame-level control or headless tests. The code below is derived from `pkg/ui/README.md`, `pkg/ui/examples/checklist.blood`, `pkg/ui/app/guide_tests.blood`, `pkg/tui/README.md`, `pkg/terminal/README.md`, and their test suites.

## Build a native desktop notes app

Create a package and add `ui` and `ui.app`. `ui` contains native code, so its dependency must allow FFI and the live-relayout callback; `ui.app` also allows FFI. Run the commands and paste every `Dep` and `Grant` line they print.

```bash title="Terminal"
blood new notes-ui
cd notes-ui
blood pkg add ui --allow-ffi --allow-callback blood_ui_live_relayout_cb
blood pkg add ui.app --allow-ffi
blood pkg lock
```

The manifest declares both packages with `allow_ffi: true` on each and the callback on `ui`:

```blood title="package.blood"
Package {
    name: "notes-ui"
    entry: "notes_ui.main"
    deps: [
        Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] }
        Dep { name: "ui.app", source: .Blood, allow_ffi: true }
    ]
}
```

`allow_callbacks` is accepted only on `.Blood` and `.Git` dependencies. The callback lets the window redraw while you drag its edge. If `blood pkg add` prints grant lines for `ui`'s pure-Blood dependencies, keep them.

The app is a release checklist with four switches, a progress bar, and two buttons. It follows the checklist example closely: messages are `Copy`, state is `Copy` with defaults, `draw` describes the whole window, and `on` updates state.

```blood title="src/main.blood"
namespace notes_ui

const ITEMS: [str; 4] = [
    "Review draft", "Verify links", "Update changelog", "Publish release",
]

@derive(Copy, Eq)
enum Msg { Toggle(u64), Publish, Reset }

@derive(Copy)
struct State {
    done: [bool; 4] = [true, true, true, false]
    published: bool = false
}

fn draw(s: State, mut v: ui.View<Msg>) {
    let t = ui.Theme.dark()
    let done: u64 = 0
    for ok in s.done { if ok { done += 1 } }
    let root = v.style(ui.Style { bg: .Some(t.bg), pad: ui.Insets.all(28.0) })
    let title = v.style(ui.Style { font: ui.Font.sized(20.0, ui.FACE_SEMIBOLD) })
    let muted = v.style(ui.Style { color: .Some(t.muted) })
    let card = v.style(ui.Style {
        radius: 12.0, corners: .Squircle, bg: .Some(t.surface)
        border_w: 1.0, border: .Some(t.border), clip_children: true
    })
    let publish = ui.kit.ButtonStyle {
        kind: .Primary, size: .Lg, radius: 10.0, fill: true
        disabled: done < 4u64 || s.published
    }
    let reset = ui.kit.ButtonStyle { kind: .Secondary, size: .Md, radius: 10.0 }
    let label = if s.published { "Published" } else { "Publish" }
    v.col("root", ui.Box { h: .Fill, gap: 20.0, style: root }) { mut v =>
        v.col("top", ui.Box { gap: 10.0 }) { mut v =>
            v.row("head", ui.Box { align: .Center }) { mut v =>
                v.text("title", "Release checklist", title)
                v.space()
                v.text("count", "${done} of 4", muted)
            }
            ui.kit.progress_bar(mut v, "bar", done.to_f32() / 4.0, 0.0, .Dark)
        }
        v.col("card", ui.Box { style: card }) { mut v =>
            for i in 0..4u64 {
                if i > 0 { ui.kit.divider_h(mut v, "d${i}", .Dark) }
                ui.kit.switch(mut v, ITEMS[i], ITEMS[i], s.done[i], .Toggle(i), .Dark)
            }
        }
        v.row("buttons", ui.Box { gap: 8.0 }) { mut v =>
            ui.kit.button(mut v, "publish", label, publish, .Dark, .Publish)
            ui.kit.button(mut v, "reset", "Reset", reset, .Dark, .Reset)
        }
    }
}

fn update(mut s: State, move msg: Msg) {
    match msg {
        .Toggle(i) => { s.done[i] = !s.done[i]; s.published = false }
        .Publish => s.published = true
        .Reset => {
            for i in 0..4u64 { s.done[i] = false }
            s.published = false
        }
    }
}

fn on(mut s: State, move msg: Msg, mut _cmds: ui.Cmds<Msg>) {
    update(mut s, move msg)
}

pub fn main() -> u8 {
    provide { ui.WindowHost } {
        ui.app.run("Release checklist", 420.0, 360.0, State {}, draw, on)
    }
}
```

`ui.app.run(title, w, h, move state, draw, on)` opens one dark standard window, calls `draw` when the window needs a frame, calls `on` with each message, and returns `0` on a clean close or `2` if the window could not be opened. Its `on` signature returns nothing; the alternative `ui.run` in `pkg/ui` uses an `on` that returns `ui.Cmds<Msg>` and is what the checklist example uses. `ui.Cmds` can schedule a delayed message, move focus, animate a node, request fullscreen, or queue a quit, through `send`, `after`, `focus`, `animate`, `quit`, and `push`.

The layout contracts are worth internalizing. `v.col`, `v.row`, and `v.stack` take a key and a `ui.Box`; the key names the node among its siblings so focus and animation survive redraws. `ui.Box` defaults to full width and content height; `h: .Fill` fills vertically. `v.style(ui.Style { ... })` interns a style for the current frame and returns a `ui.StyleId`; never keep a `StyleId` across frames. `ui.kit.switch`, `ui.kit.button`, `ui.kit.divider_h`, and `ui.kit.progress_bar` are ready-made controls from `ui.kit`; each takes the view and a key first, and most take a theme (`.Dark` or `.Light`).

Build and run it:

```bash title="Terminal"
blood check
blood test
blood run
```

Your machine needs these to build and open a window:

| Platform | Needs |
| --- | --- |
| macOS | Xcode Command Line Tools 16.3 or newer |
| Linux | Clang 19 or newer, a Vulkan driver, `wgpu-native` v29, and development packages for Wayland, XCB, xkbcommon, FreeType, HarfBuzz, and Fontconfig |
| Windows | Experimental; `ui` uses Win32, Direct3D 12, and DirectWrite |

On Linux, a build without the development packages still supports headless tests. Opening a native window or rendering a PNG needs the renderer; without it, `ui.run` returns `2`. To use an unpacked `wgpu-native` v29 outside system search paths, point `BLOOD_CC` at a Clang wrapper named `wgpu-clang` (no `.sh` suffix) with `-DUI_LINUX_HAS_WGPU=1`, include and library flags for the unpacked prefix, and `-Wl,-rpath` for its `lib` directory. The `ui` README also documents the `memory_hints` rebuild that lowers wgpu-native's default 128 MiB device and 64 MiB CPU reservations to 8 MiB and 4 MiB.

## Test the native app without a window

The same `draw` and `on` run headlessly. `ui.FakeShell {}` stands in for the GPU, `ui.OutlineText {}` stands in for fonts, and `ui.Scene.open<Msg>(capacity, width, height)` owns the retained tree and focus state. `w.step_with` builds and lays out one frame; `w.input_with` routes an input event and calls `on`.

```blood title="src/main.blood"
fn on_scene(mut s: State, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg> {
    update(mut s, move msg)
    move cmds
}

test "switches toggle and Reset clears every item" {
    let s = State {}
    let w = ui.Scene.open<Msg>(64u64, 420.0, 360.0)
    let sh = ui.FakeShell {}
    let _ = w.step_with(s, mut sh, ui.OutlineText {}, draw)

    let fourth: ui.Id = ui.key("root").child("card").child(ITEMS[3]).child("action")
    w.input_with(mut s, .Activate { id: fourth }, draw, on_scene)
    assert s.done[3]
    assert !s.published

    let reset: ui.Id = ui.key("root").child("buttons").child("reset")
    w.input_with(mut s, .Activate { id: reset }, draw, on_scene)
    assert !s.done[0] && !s.done[1] && !s.done[2] && !s.done[3]
    assert !s.published
}
```

Node ids follow the key path. A `ui.kit.button` uses its key directly under its parent (`root/buttons/reset`). A `ui.kit.switch` inserts an `action` child under its key (`root/card/<item key>/action`). Focus is not required for `.Activate { id }`, though the node must exist in the last laid-out frame; when a frame's set of focusable nodes changes, call `w.step_with` again before activating something new.

`ui.FakeShell` records what was drawn without touching a GPU. When you need to inspect the actual frame buffer, use the headless window constructor `ui.Window.headless(theme)` (also `ui.Window.headless_with(theme, surface_mode, capabilities)`) and read counters such as `sh.core.fb.quads` or `sh.core.fb.runs`. Tests in `pkg/ui` use this to check canvas strokes, runs, and accessibility nodes. For allocation tests, warm the scene twice and call `w.invalidate()` before comparing `std.perf.heap_allocs()`.

## Build a terminal app with pkg/tui

`pkg/tui` uses the same model with whole-cell integer layout and no GPU dependency. Its `draw` receives a `tui.View<Msg>`, leaves return nothing, and `update` returns a `tui.Action` such as `.Redraw`, `.Quit`, or `.None`. Input that produces a message goes to `update`; every other event goes to the `on_key` callback.

Create a package and add `tui`, then paste the printed `Dep` and `Grant` lines. Because `main` talks to the terminal through C calls, the manifest also declares `ffi: Ffi {}`. The resulting manifest matches the one in `pkg/tui/README.md`:

```blood title="package.blood"
Package {
    name: "notes-tui"
    version: "0.1.0"
    entry: "notes_tui.main"
    ffi: Ffi {}
    deps: [Dep { name: "tui", source: .Blood, caps: [.Env], allow_ffi: true }]
    grants: [Grant { via: ["tui", "terminal"], source: .Blood, caps: [.Env], allow_ffi: true }]
}
```

Here is the complete counter-style app with Add and Reset buttons:

```blood title="src/main.blood"
namespace notes_tui

@derive(Copy, Eq)
enum Msg { Add, Reset }

@derive(Copy)
struct State { count: u64 = 0 }

fn draw(s: State, mut v: tui.View<Msg>) {
    v.col(tui.Box { padding: .all(1) }) { mut v =>
        v.text("Count: ${s.count}", .{ bold: true })
        v.button("add", "Add one", .Add)
        v.button("reset", "Reset", .Reset)
        v.text("Enter adds one, q quits", .{ dim: true })
    }
}

fn update(mut s: State, msg: Msg) -> tui.Action {
    match msg {
        .Add => {
            s.count += 1
            .Redraw
        }
        .Reset => {
            s.count = 0
            .Redraw
        }
    }
}

fn on_key(ev: terminal.Event) -> tui.Action {
    if tui.matches_chord(tui.chord('q', 0), ev) { .Quit } else { .None }
}

pub fn main() -> u8 {
    provide { std.sys.Host, std.os.Libc, std.os.ExitCleanup, terminal.HostSys, terminal.TermWakeCtlSys } {
        let config = tui.RunConfig { title: "notes" }
        let rt = tui.Runtime.new<Msg>(80, 24, ui.tokens.Theme.Dark, terminal.caps_from_env(), config)
        let wake = terminal.WakeChannel.open()
        defer terminal.WakeChannel.close(move wake)
        let inbox = std.sync.Channel.new<Msg>(16)
        defer std.sync.Channel.release(inbox)

        let state = State { count: 0 }
        let status = tui.run(
            mut rt, mut state, config, wake, inbox,
            { mut s, mut v => draw(s, mut v) },
            { mut s, move msg => update(mut s, msg) },
            { _, ev, _ => on_key(ev) },
        )
        if status == 0 { 0 } else { 1 }
    }
}
```

`tui.run` reads the terminal's real size and follows resize events; the `80, 24` passed to `Runtime.new` is only the starting size. The first control that can take focus gets it, Tab moves to the next, and Enter, Space, or a left click presses a button. `terminal.caps_from_env()` probes the environment for color depth, glyph, and keyboard capabilities. `tui.Box` defaults to `width: .Hug, height: .Hug, align: .Stretch`, in contrast to `ui.Box`, which defaults to full width. Leaves such as `v.text` accept flat labeled options (`bold: true`, `dim: true`). `tui.run` exits on Ctrl-C if `on_key` returns `.None` for it.

For background work, take `let waker = wake.waker()` before `tui.run`, send messages to `inbox`, and call `waker.wake()`. Run the task and `tui.run` inside a `scope`, then close the channel and join the task so a channel send failure tells the worker to stop. `main` also provides `std.tasks.PoolTasks` in that case.

Test the terminal app headlessly with `tui.TestApp`, which draws into memory and needs no terminal:

```blood title="src/main.blood"
test "the buttons add and reset through TestApp" {
    let state = State { count: 0 }
    let app = tui.TestApp.new<Msg>(40u16, 8u16)
    app.draw { mut v => draw(state, mut v) }
    if app.press(terminal.KEY_ENTER, 0u8) is .Some(i) {
        update(mut state, app.rt.view.msgs[i])
    }
    app.draw { mut v => draw(state, mut v) }
    assert app.contains("Count: 1")

    let _ = app.press(terminal.KEY_TAB, 0u8)
    if app.press(terminal.KEY_ENTER, 0u8) is .Some(i) {
        update(mut state, app.rt.view.msgs[i])
    }
    app.draw { mut v => draw(state, mut v) }
    assert app.contains("Count: 0")
}
```

`TestApp.new` creates a truecolor, octant-capable Ghostty-like runtime of the given cells; `TestApp.new_mono` creates a monochrome ASCII runtime for dumb terminals. `app.draw` builds, lays out, paints, and encodes a frame and returns the encoded byte count. `app.press(code, mods)` routes a key press and returns the message index it emitted, if any; resolve that index against `app.rt.view.msgs`. `app.click(col, row)` routes a left mouse press, `app.feed_bytes` runs the input decoder, `app.contains`, `app.text`, and `app.row` inspect captured text, and `app.ansi_len` and `app.ansi_str` inspect the last encoded frame. Run `blood test` to execute it with no terminal attached.

## Drop to pkg/terminal for raw cells

`pkg/tui` sits on `pkg/terminal`. Reach for `pkg/terminal` directly when you need to paint individual cells or build your own retained model. A `terminal.Screen` owns a cell `Grid`, a diff `Encoder`, the input decoder, the capability state, and the output buffer. `Screen.present(rev)` encodes only what changed since the last presented revision and returns the byte count (`0` when unchanged). `Screen.read_event_at(input, now)` decodes one event and applies terminal reports such as resizes and color answers before returning it.

Add `terminal` (with caps `[.Env]` and `allow_ffi: true`) and `ui.tokens` to a package where you use the layer directly, or keep the `tui` manifest above, and test the primitives headlessly:

```blood title="src/terminal_smoke.blood"
namespace notes_tui

test "a Screen encodes a changed frame once and decodes a key" {
    let look: terminal.Look = terminal.Look {
        theme: ui.tokens.Theme.Dark,
        depth: std.sys.ColorDepth.Truecolor,
    }
    let u = terminal.Screen.new(look, 20u16, 2u16)
    let _ = terminal.put_char(mut u.grid, 0u64, 0u64, std.text.Char('h'), terminal.default_style())
    let n: u64 = u.present(1u64)
    assert n > 0u64
    assert u.present(1u64) == 0u64

    u.keys_from_start()
    let ev: terminal.Event = u.read_event_at(b"q", 10u64)
    match ev {
        terminal.Event.Key { code, .. } => assert code == 113u32,
        _ => assert false,
    }
}
```

The host loop around this screen has a strict contract. Call `u.keys_from_start()` before each read that starts fresh (or `keys_from_host(h)` for bytes returned by `Host.read`, so synthetic resize and resume reports stay distinct), then drain `u.read_event(input)` until it returns `terminal.Event.None`. Compute a wait cap with `u.wait_deadline(app_deadline)`. Each turn, call `u.present(rev)` to fill `u.out` and get the byte count, then pass that count to `h.show(mut u, bytes)` even when it is `0`, because `Host.show` applies terminal capability answers and mode changes. `Host` owns raw-mode entry, size, wait, wake, and teardown, and pairs with `std.os.ExitCleanup` so a crash restores the terminal. On macOS and Linux the host wait and wake live in the standard runtime; on Windows it uses the Win32 Console backend. For untrusted text, `terminal.has_term_hazard(s)` scans without allocating and `terminal.sanitize(s)` clones clean input; `terminal.push_sanitized` and `sanitize_visible` handle single-line and visible-escape output. `tui.run` already implements this loop, including focus and hover settlement and resize handling.

:::tip Shared tokens, different renderers
`pkg/ui`, `pkg/tui`, and `pkg/terminal` share `pkg/ui/tokens` and `pkg/ui/doc`. Keep colors, theme choices, key names, and text measurement in that shared vocabulary rather than hard-coding values in a draw function. Both UI stacks also prefer content-sized boxes and explicit keys for focusable containers, so state that survives redraw is named, not positional.
:::

:::trap Graphics and platform caveats
`pkg/ui` requires native code and the renderer. On macOS you need Xcode Command Line Tools 16.3 or newer; on Linux you need Clang 19 or newer, a Vulkan driver, `wgpu-native` v29, and the Wayland, XCB, xkbcommon, FreeType, HarfBuzz, and Fontconfig development packages. Without the renderer, `blood test` headless tests still pass on Linux, but opening a window fails and `ui.run` returns `2`. Windows support is experimental. Screen reader support and input methods on Wayland have the limits documented in the `ui` README, and `frost` style works only on macOS. On all platforms, a `ui.StyleId` is valid for one frame only.
:::

:::exercise Add a toggle for an existing note
Add a fifth note to the native checklist by changing `ITEMS` and `State.done` to length 5, then update the progress math and the publish enable condition. In the headless test, activate the fifth switch and assert that `done` counts all five and the publish button becomes enabled.

:::answer
Change the array type in both places and derive the count from the array length instead of hard-coding 4:

```blood
const ITEMS: [str; 5] = [
    "Review draft", "Verify links", "Update changelog", "Publish release", "Archive notes",
]

@derive(Copy)
struct State {
    done: [bool; 5] = [true, true, true, false, false]
    published: bool = false
}

// In draw:
ui.kit.progress_bar(mut v, "bar", done.to_f32() / 5.0, 0.0, .Dark)
// ButtonStyle:
disabled: done < 5u64 || s.published
// Text label:
v.text("count", "${done} of 5", muted)
// In update Reset:
for i in 0..5u64 { s.done[i] = false }
```

```blood
test "the fifth switch counts toward publishing" {
    let s = State {}
    let w = ui.Scene.open<Msg>(64u64, 420.0, 420.0)
    let sh = ui.FakeShell {}
    let _ = w.step_with(s, mut sh, ui.OutlineText {}, draw)
    let fifth: ui.Id = ui.key("root").child("card").child(ITEMS[4]).child("action")
    w.input_with(mut s, .Activate { id: fifth }, draw, on_scene)
    assert s.done[4]
    let count: u64 = 0
    for ok in s.done { if ok { count += 1 } }
    assert count == 5u64
    let _ = w.step_with(s, mut sh, ui.OutlineText {}, draw)
    let publish: ui.Id = ui.key("root").child("buttons").child("publish")
    w.input_with(mut s, .Activate { id: publish }, draw, on_scene)
    assert s.published
}
```
:::

:::
## What comes next

You can now build and test both native desktop and terminal interfaces, and you know which layer owns headless testing in each. Continue with [Capstone: Run Blood in the browser with WebAssembly](capstone-wasm-browser.html) to move the same draw-and-update shape into a browser, or read [Capstone: Build a command-line app](capstone-cli.html) for the console counterpart. For the shared guide cards, run `blood guide ui` and inspect the package READMEs with `blood show`.
