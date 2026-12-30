Build a minimal web framework on `pkg/http`'s `App` service and `RouterBuilder`: request context, handler services, composable middleware, escaped HTML and JSON responses, and socket-free tests.

## 1. Core `pkg/http` primitives

```blood
pub service App {
    fn routes(mut b: RouterBuilder) fails { RouteConflict }
    fn handle(mut req: Request) -> Response
}
```

- `RouterBuilder.add(method, pattern, id, policy)` matches `static > inline-affix > {param} > *catch-all`, adds implicit `HEAD` for `GET`, and generates `405 Allow`. `compile` fails `RouteConflict` on duplicates/bad patterns.
- `Request`: `method()`, `path()`, `query()`, `body_bytes()`, `header(name)`, `param(i)`, `route_id()`, `route_pattern()`, `bearer()`, `json<T>()`.
- `Response`: `text`, `ok`, `json<T>`, `bytes`, `html`, `status`, `empty`, `no_content`, `with_header`, `with_added_header`, `header`, `wrong_method(allow)`, `into_json_error`.

## 2. Create the package

```bash title="Terminal"
blood new webfw
cd webfw
blood pkg add http
blood pkg add html
blood pkg lock
```

```blood title="package.blood"
Package {
    name: "webfw"
    entry: "web.main"
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "html", source: .Blood, caps: [] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

## 3. Define context, errors, and handler service

```blood title="src/main.blood"
namespace web

@derive(std.Json, Eq, Show)
struct NoteView { id: u64, text: str }

@derive(std.Json)
struct NoteDraft { text: str }

enum PageError { Missing }

impl http.Status for PageError {
    fn status(_e: Self) -> u16 { 404u16 }
}

struct Ctx { trace: str, pattern: str, route_id: u32 }

fn Ctx.new(req: http.Request, trace: str) -> Ctx {
    let pattern: str = match req.route_pattern() { .Some(p) => p.to_owned(), .None => "" }
    Ctx { trace: trace.clone(), pattern, route_id: req.route_id() }
}

service Pages {
    fn home(ctx: Ctx) -> http.Response
    fn greet(ctx: Ctx, name: str) -> http.Response
    fn show_note(ctx: Ctx, id: u64) -> http.Response fails { PageError }
    fn create_note(ctx: Ctx, body: [u8]) -> http.Response fails { PageError }
}
```

`route_pattern()` returns the template (e.g. `"/notes/{id}"`), keeping logs low-cardinality.

## 4. Implement `WebApp` and live pages

Call `http.unmatched_response(req)` first so `404`/`405` are handled before your match. `BodyPlan.Discard` rejects non-empty `GET` bodies with `413`.

```blood title="src/main.blood"
fn parse_id(s: str) -> Option<u64> {
    if s.len() == 0u64 { return .None }
    for i in 0..s.len() {
        let b: u8 = s.byte(i)
        if b < '0' || b > '9' { return .None }
    }
    .Some(std.num.parse_u64(s) catch { std.Malformed { .. } => return .None, std.Overflow => return .None })
}

layer WebApp: http.App needs { Pages } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        b.add(http.Method.Get, "/", 0u32)?
        b.add(http.Method.Get, "/hello", 1u32)?
        b.add(http.Method.Get, "/notes/{id}", 2u32, http.RoutePolicy { body_plan: http.BodyPlan.Discard })?
        b.add(http.Method.Post, "/notes", 3u32)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if http.unmatched_response(req) is .Some(res) { return res }
        let ctx: Ctx = Ctx.new(req, req.header("X-Trace") ?? "none")
        match req.route_id() {
            0u32 => Pages.home(ctx),
            1u32 => Pages.greet(ctx, req.header("X-Name") ?? "world"),
            2u32 => {
                let .Some(raw) = req.param(0u64) else { return http.Response.status_json(400u16) }
                let .Some(id) = parse_id(raw) else {
                    return http.Response.error_json(400u16, "invalid_id", "id must be a non-negative integer")
                }
                try { Pages.show_note(ctx, id)? } catch { err => http.Response.status_json_of(err) }
            },
            3u32 => try { Pages.create_note(ctx, req.body_bytes())? } catch { err => http.Response.status_json_of(err) },
            _ => http.Response.status(404u16),
        }
    }
}
```

`html"..."` auto-escapes interpolated values in data context:

```blood title="src/main.blood"
layer PagesLive: Pages {
    fn home(_ctx: Ctx) -> http.Response {
        let count: u64 = 3u64
        http.Response.html(200u16, html"<h1>Notes</h1><p>${count} notes in the demo</p>")
    }
    fn greet(_ctx: Ctx, name: str) -> http.Response {
        http.Response.html(200u16, html"<p>Hello, ${name}!</p>")
    }
    fn show_note(_ctx: Ctx, id: u64) -> http.Response fails { PageError } {
        if id == 0u64 { fail PageError.Missing }
        http.Response.json(200u16, NoteView { id, text: "note-${id}" })
    }
    fn create_note(_ctx: Ctx, body: [u8]) -> http.Response fails { PageError } {
        let draft: NoteDraft = std.json.decode_bytes<NoteDraft>(body) catch {
            _ => return http.Response.status_json(422u16),
        }
        http.Response.json(201u16, NoteView { id: 1u64, text: draft.text.clone() })
    }
}
```

## 5. Stack middleware as `App` layers

Each middleware implements `http.App` and `needs { http.App }`. The last provided layer is outermost.

```blood title="src/main.blood"
layer WithTrace: http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } { http.App.routes(mut b)? }
    fn handle(mut req: http.Request) -> http.Response {
        http.App.handle(mut req).with_added_header("X-Trace", "web-1")
    }
}

layer JsonErrors: http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } { http.App.routes(mut b)? }
    fn handle(mut req: http.Request) -> http.Response {
        http.App.handle(mut req).into_json_error()
    }
}

layer WithCors(move cfg: http.CorsConfig): http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } { http.App.routes(mut b)? }
    fn handle(mut req: http.Request) -> http.Response {
        if req.cors_preflight(cfg) is .Some(pre) { return pre }
        let res: http.Response = http.App.handle(mut req)
        req.apply_cors(mut res, cfg)
        res
    }
}
```

Group routes with `b.push_prefix("/api/v1")?`, `b.add(...)`, and `b.pop_prefix()`.

## 6. Test without a socket and serve

```blood title="src/main.blood"
layer FakePages: Pages {
    fn home(_ctx: Ctx) -> http.Response { http.Response.text(200u16, "stub home") }
    fn greet(_ctx: Ctx, _name: str) -> http.Response { http.Response.text(200u16, "stub greet") }
    fn show_note(_ctx: Ctx, id: u64) -> http.Response fails { PageError } {
        if id == 7u64 { http.Response.text(200u16, "stub note") } else { fail PageError.Missing }
    }
    fn create_note(_ctx: Ctx, _body: [u8]) -> http.Response fails { PageError } {
        http.Response.text(201u16, "stub created")
    }
}

test "routing, pages, and JSON error shaping" {
    provide { FakePages, WebApp, JsonErrors, WithTrace } {
        let home = http.call(http.Method.Get, "/")
        assert home.status == 200u16 && home.headers.contains("X-Trace: web-1\r\n")
        assert std.bytes.eq(home.body.as_bytes(), "stub home")

        assert http.call(http.Method.Get, "/notes/7").status == 200u16
        let missing = http.call(http.Method.Get, "/notes/8")
        assert missing.status == 404u16 && missing.content_type == "application/json"
        assert std.bytes.eq(missing.body.as_bytes(), "{\"code\":\"not_found\",\"message\":\"Not Found\"}")

        let bad_id = http.call(http.Method.Get, "/notes/abc")
        assert bad_id.status == 400u16
        assert std.bytes.eq(bad_id.body.as_bytes(), "{\"code\":\"invalid_id\",\"message\":\"id must be a non-negative integer\"}")

        let wrong_method = http.call(http.Method.Delete, "/notes/7")
        assert wrong_method.status == 405u16 && wrong_method.headers.contains("Allow: GET, HEAD\r\n")
    }
}
```

```blood title="src/main.blood"
test "HTML escaping and CORS headers" {
    provide { PagesLive, WebApp } {
        let res = http.call(http.Method.Get, "/hello", "X-Name: <script>alert(1)</script>\r\n", "")
        assert res.status == 200u16 && res.content_type == "text/html; charset=utf-8"
        let body: str = std.bytes.to_str(res.body.as_bytes()) ?? ""
        assert std.text.contains(body, "&lt;script&gt;")
    }

    let cfg = http.CorsConfig {
        allow_origins: ["https://app.example"],
        allow_methods: "GET, POST, OPTIONS",
        allow_headers: "X-Name, Content-Type",
    }
    provide { PagesLive, WebApp, WithCors(move cfg) } {
        let pre = http.call(http.Method.Options, "/", "Origin: https://app.example\r\nAccess-Control-Request-Method: POST\r\n", "")
        assert pre.status == 204u16 && pre.headers.contains("Vary: Origin\r\n")
        let miss = http.call(http.Method.Get, "/missing", "Origin: https://app.example\r\n", "")
        assert miss.status == 404u16 && miss.headers.contains("Access-Control-Allow-Origin: https://app.example\r\n")
    }
}

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, PagesLive, WebApp, JsonErrors, WithTrace } {
        std.sys.Stdio.eprintln("http://localhost:8080/")
        http.serve(8080)?
    }
}
```

For wire-level checks, use `http.call_req(TestReq.get("/hello"), http.Config {})`.

:::tip Prefer derives for API surfaces
Use `@derive(http.Api)` for standard JSON APIs; keep manual `http.App` layers for bespoke dispatch or middleware.
:::

:::trap Pre-alpha API churn and limits
`pkg/http` is pre-alpha with unaudited TLS/crypto. Routes allow at most 16 path captures, 8 KiB / 32-field heads, and 1 MiB bodies; a handler trap exits the process with status `101`.
:::

:::exercise Add a `DELETE /notes/{id}` route
Add `remove_note` to `Pages`, wire arm `4u32` in `WebApp`, stub it in `FakePages`, and test `204` vs `404`.

:::answer
```blood
// service Pages:
fn remove_note(ctx: Ctx, id: u64) -> http.Response fails { PageError }
// WebApp.routes:
b.add(http.Method.Delete, "/notes/{id}", 4u32)?
// WebApp.handle:
4u32 => {
    let .Some(raw) = req.param(0u64) else { return http.Response.status_json(400u16) }
    let .Some(id) = parse_id(raw) else { return http.Response.error_json(400u16, "invalid_id", "id must be a non-negative integer") }
    try { Pages.remove_note(ctx, id)? } catch { err => http.Response.status_json_of(err) }
},
// FakePages:
fn remove_note(_ctx: Ctx, id: u64) -> http.Response fails { PageError } {
    if id == 7u64 { http.Response.no_content() } else { fail PageError.Missing }
}
test "DELETE maps success and missing to 204 and 404" {
    provide { FakePages, WebApp, JsonErrors } {
        assert http.call(http.Method.Delete, "/notes/7").status == 204u16
        let missing = http.call(http.Method.Delete, "/notes/8")
        assert missing.status == 404u16 && missing.content_type == "application/json"
    }
}
```
:::
:::

## What comes next

Continue with [Capstone: Build a JSON API and web service](capstone-json-api.html), [Error handling with ?, ??, catch, and try](error-handling.html), or [Deterministic tests with services and MemFs](deterministic-tests-services.html).
