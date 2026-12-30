Build two interfaces over the same `Msg`/`State`/`draw`/`update` architecture: a native GPU window (`pkg/ui`) and a terminal app (`pkg/tui`), both testable headlessly.

| Layer | Purpose |
|---|---|
| `pkg/ui` | Native GPU windows, layout, controls, keyboard, accessibility |
| `pkg/tui` | Retained-frame terminal widgets with integer cell layout |
| `pkg/terminal` | Raw cell grid, diff encoder, input decoder, sync host |

## 1. Set up the native desktop app

```bash title="Terminal"
blood new notes-ui
cd notes-ui
blood pkg add ui --allow-ffi --allow-callback blood_ui_live_relayout_cb
blood pkg add ui.app --allow-ffi
blood pkg lock
```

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

`allow_callbacks` applies only to `.Blood`/`.Git` deps and enables live redraw while dragging window edges.

## 2. Define state, `draw`, `update`, and `main`

`ui.Box` defaults to full width and content height (`h: .Fill` fills vertically). Always pass stable sibling keys to `col`, `row`, `stack`, and `ui.kit.*` controls.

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
```

```blood title="src/main.blood"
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

`ui.app.run` returns `0` on clean close or `2` if the window cannot open. `ui.run` uses an `on` returning `ui.Cmds<Msg>` (`send`, `after`, `focus`, `animate`, `quit`, `push`).

```bash title="Terminal"
blood check && blood test && blood run
```

| Platform | Window requirements |
|---|---|
| macOS | Xcode Command Line Tools 16.3+ |
| Linux | Clang 19+, Vulkan, `wgpu-native` v29, Wayland, XCB, xkbcommon, FreeType, HarfBuzz, Fontconfig (use `BLOOD_CC` wrapper `wgpu-clang` for unpacked wgpu) |
| Windows | Experimental (Win32, D3D12, DirectWrite) |

## 3. Test the native app headlessly

`ui.FakeShell` and `ui.OutlineText` replace GPU and fonts. Node IDs follow key paths (`ui.kit.switch` adds an `action` child). For framebuffer counters, use `ui.Window.headless(theme)` (`sh.core.fb.quads`, `runs`).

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
    assert s.done[3] && !s.published

    let reset: ui.Id = ui.key("root").child("buttons").child("reset")
    w.input_with(mut s, .Activate { id: reset }, draw, on_scene)
    assert !s.done[0] && !s.done[1] && !s.done[2] && !s.done[3] && !s.published
}
```

## 4. Build a terminal app with `pkg/tui`

`pkg/tui` uses the same model with whole-cell integer layout and no GPU. `tui.Box` defaults to `width: .Hug, height: .Hug, align: .Stretch`.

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
        .Add => { s.count += 1; .Redraw }
        .Reset => { s.count = 0; .Redraw }
    }
}

fn on_key(ev: terminal.Event) -> tui.Action {
    if tui.matches_chord(tui.chord('q', 0), ev) { .Quit } else { .None }
}
```

```blood title="src/main.blood"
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

Test headlessly with `tui.TestApp` (`TestApp.new_mono` for ASCII):

```blood title="src/main.blood"
test "the buttons add and reset through TestApp" {
    let state = State { count: 0 }
    let app = tui.TestApp.new<Msg>(40u16, 8u16)
    app.draw { mut v => draw(state, mut v) }
    if app.press(terminal.KEY_ENTER, 0u8) is .Some(i) { update(mut state, app.rt.view.msgs[i]) }
    app.draw { mut v => draw(state, mut v) }
    assert app.contains("Count: 1")

    let _ = app.press(terminal.KEY_TAB, 0u8)
    if app.press(terminal.KEY_ENTER, 0u8) is .Some(i) { update(mut state, app.rt.view.msgs[i]) }
    app.draw { mut v => draw(state, mut v) }
    assert app.contains("Count: 0")
}
```

For background work, call `wake.waker().wake()` after sending to `inbox`, inside a `scope` with `std.tasks.PoolTasks`.

## 5. Drop to `pkg/terminal` for raw cells

`terminal.Screen` owns a cell `Grid`, diff `Encoder`, input decoder, and output buffer. `present(rev)` returns `0` when unchanged; `read_event_at(input, now)` decodes events. Use `terminal.has_term_hazard` / `sanitize` on untrusted text.

```blood title="src/terminal_smoke.blood"
namespace notes_tui

test "a Screen encodes a changed frame once and decodes a key" {
    let look = terminal.Look { theme: ui.tokens.Theme.Dark, depth: std.sys.ColorDepth.Truecolor }
    let u = terminal.Screen.new(look, 20u16, 2u16)
    let _ = terminal.put_char(mut u.grid, 0u64, 0u64, std.text.Char('h'), terminal.default_style())
    assert u.present(1u64) > 0u64
    assert u.present(1u64) == 0u64

    u.keys_from_start()
    match u.read_event_at(b"q", 10u64) {
        terminal.Event.Key { code, .. } => assert code == 113u32,
        _ => assert false,
    }
}
```

:::tip Shared tokens, different renderers
Keep theme, colors, keys, and text metrics in `pkg/ui/tokens` and `pkg/ui/doc` across `ui`, `tui`, and `terminal`.
:::

:::trap Graphics and platform caveats
Headless `blood test` passes without a renderer on Linux, but opening a window fails (`ui.run` returns `2`). `frost` is macOS-only, Windows is experimental, and a `ui.StyleId` is valid for one frame only.
:::

:::exercise Add a fifth checklist item
Extend `ITEMS` and `State.done` to length 5, update progress and publish checks, and verify in a headless test.

:::answer
```blood
const ITEMS: [str; 5] = [
    "Review draft", "Verify links", "Update changelog", "Publish release", "Archive notes",
]

@derive(Copy)
struct State { done: [bool; 5] = [true, true, true, false, false], published: bool = false }
// Replace 4 with 5 in progress_bar, disabled check, count label, and Reset loop.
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
    let _ = w.step_with(s, mut sh, ui.OutlineText {}, draw)
    let publish: ui.Id = ui.key("root").child("buttons").child("publish")
    w.input_with(mut s, .Activate { id: publish }, draw, on_scene)
    assert s.published
}
```
:::
:::

## What comes next

Continue with [Capstone: Run Blood in the browser with WebAssembly](capstone-wasm-browser.html) or [Capstone: Build a command-line app](capstone-cli.html). Run `blood guide ui` for the shared card.
