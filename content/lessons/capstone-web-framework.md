This capstone assembles a small web framework from the primitives `pkg/http` already exposes: a compiled router, an application service, typed request access, response constructors, and status mapping. You will build a request context, a page-handler service, composable middleware layers, JSON and HTML responses, and tests that run the whole stack without a socket.

The point is not to replace `@derive(http.Api)`. It is to show what a framework layer looks like in Blood and why `http.App` and `http.RouterBuilder` are shaped the way they are. Every type, function, and attribute in the code below is taken from `pkg/http/README.md`, `pkg/http/app/app.blood`, `pkg/http/app/router.blood`, `pkg/http/app/routes.blood`, and the tests `app_tests.blood` and `derive_api_tests.blood`. The pre-alpha status of `pkg/http` matters here: these APIs are public and tested, but they will change before 1.0.

## The primitives you build on

The most useful layer is the `http.App` service. It has two operations: `routes` registers patterns on a `RouterBuilder`, and `handle` answers one already-routed request.

```blood
pub service App {
    fn routes(mut b: RouterBuilder) fails { RouteConflict }
    fn handle(mut req: Request) -> Response
}
```

`RouterBuilder.add(method, pattern, id, policy)` queues a route with a numeric id. `RouterBuilder.compile` rejects duplicate ids, duplicate routes, ambiguous parameter names, and malformed patterns with `RouteConflict` before any socket is bound. Matching is precedence-ordered `static > inline-affix > {param} > *catch-all`, with implicit `HEAD` for `GET` routes and canonical `405 Allow` headers. `http.call(method, target, headers, body)` compiles the routes and dispatches a synthetic request with no socket. `http.compile_app()` plus `http.dispatch(router, mut req)` reuse one compiled router across calls.

A `Request` carries the parsed head, the raw query bytes, captured route parameters, the body span, and a reusable receive buffer. Useful accessors are `method()`, `path()`, `query()`, `body_bytes()`, `header(name)`, `param(index)`, `route_id()`, `route_pattern()`, `bearer()`, and `json<T>()`. `http.unmatched_response(req)` turns a dispatch miss into the canonical `404` or `405` response. `Response` gives you `text(status, body)`, `ok(body)`, `json<T>(status, value)`, `bytes(status, bytes)`, `html(status, html)`, `status(status)`, `empty(status)`, `no_content()`, `with_header`, `with_added_header`, `header`, and `wrong_method(allow)`. `Body` is `Empty`, `Text(str)`, `Bytes(Vec<u8>)`, or `SizedEmpty(u64)` for `HEAD`.

Below `App` sit the route-table helpers (`Endpoint`, `http.resolve`, `http.openapi`) and the raw connection trait `http.Handler` (with `check_head` and `handle` writing bytes into a transmission buffer, served by `http.serve_handler`). Framework code should normally stay on `App`: it gets routing, `HEAD`, `405`, request parsing, and the test kit for free.

## Create the package

Create a package and add `http` and `html`. The framework code uses `html"..."` templates, and `html` is a direct dependency even though `http` also depends on it.

```bash title="Terminal"
blood new webfw
cd webfw
blood pkg add http
blood pkg add html
blood pkg lock
```

Use the `Dep` and `Grant` lines `blood pkg add` prints. The manifest for this project is:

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

Put the framework and the app in `src/main.blood` under `namespace web`. `html` is pure Blood with `caps: []` and no FFI, so it needs no grant of its own.

## Request context and handler services

A framework needs something to hand handlers besides a mutable `Request`. `pkg/http` already provides two useful patterns: `http.At<R>`, a typed mount cursor that pairs a routed `Request` with a route-table marker, and plain project-specific values extracted from the request. Here the context is an owned value with the matched route metadata and a trace tag.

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

struct Ctx {
    trace: str,
    pattern: str,
    route_id: u32,
}

fn Ctx.new(req: http.Request, trace: str) -> Ctx {
    let pattern: str = match req.route_pattern() {
        .Some(p) => p.to_owned(),
        .None => "",
    }
    Ctx { trace: trace.clone(), pattern: pattern, route_id: req.route_id() }
}
```

Parameters borrow by default, so `Ctx.new(req, trace)` reads `req` and clones what survives beyond the call. `route_pattern()` returns the registered template, such as `"/notes/{id}"`, not the raw path, which keeps logs and metrics low-cardinality and avoids echoing untrusted text.

Handlers are a `service`, which makes them swappable in tests and keeps framework routing separate from page logic. Each operation takes the context plus only the request pieces it needs.

```blood title="src/main.blood"
service Pages {
    fn home(ctx: Ctx) -> http.Response
    fn greet(ctx: Ctx, name: str) -> http.Response
    fn show_note(ctx: Ctx, id: u64) -> http.Response fails { PageError }
    fn create_note(ctx: Ctx, body: [u8]) -> http.Response fails { PageError }
}
```

The `WebApp` layer implements `http.App` and `needs { Pages }`. It owns route registration and the translation from matched route id to handler call.

```blood title="src/main.blood"
layer WebApp: http.App needs { Pages } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        b.add(http.Method.Get, "/", 0u32)?
        b.add(http.Method.Get, "/hello", 1u32)?
        b.add(http.Method.Get, "/notes/{id}", 2u32, http.RoutePolicy { body_plan: http.BodyPlan.Discard })?
        b.add(http.Method.Post, "/notes", 3u32)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if http.unmatched_response(req) is .Some(res) {
            return res
        }
        let trace: str = req.header("X-Trace") ?? "none"
        let ctx: Ctx = Ctx.new(req, trace)
        match req.route_id() {
            0u32 => Pages.home(ctx),
            1u32 => {
                let name: str = req.header("X-Name") ?? "world"
                Pages.greet(ctx, name)
            },
            2u32 => {
                let .Some(raw) = req.param(0u64) else {
                    return http.Response.status_json(400u16)
                }
                let .Some(id) = parse_id(raw) else {
                    return http.Response.error_json(400u16, "invalid_id", "id must be a non-negative integer")
                }
                let res: http.Response = try {
                    Pages.show_note(ctx, id)?
                } catch {
                    err => http.Response.status_json_of(err)
                }
                res
            },
            3u32 => {
                let res: http.Response = try {
                    Pages.create_note(ctx, req.body_bytes())?
                } catch {
                    err => http.Response.status_json_of(err)
                }
                res
            },
            _ => http.Response.status(404u16),
        }
    }
}
```

Three details are worth copying into real frameworks.

`unmatched_response(req)` must run first. It answers `404` and `405` (with `Allow`) without entering your match, and wrapper middleware layers see those outcomes too because dispatch invokes `App.handle` after matching.

`RoutePolicy { body_plan: http.BodyPlan.Discard }` records that `GET /notes/{id}` accepts no body. The server's head target match enforces `Discard` and `Buffer` caps before the body is buffered; a test in `derive_api_tests.blood` asserts that a `GET` route with a non-empty body answers `413`. Use `BodyPlan.Buffer { max_bytes: .Some(n) }`, `BodyPlan.Spool { max_bytes: n }`, or `BodyPlan.Pipe` for routes that need bodies. `RoutePolicy` also carries `max_body`, `encoding: http.ParamEncoding.Strict` (the default; `Encoded` permits `%2F` inside a captured parameter), and `route_kind` (`Reply`, `Sse`, `Upgrade`).

Handler failures map through `http.Status`. `PageError.Missing` answers `404`; `Response.status_json_of(err)` reads only the status, so an error carrying internal fields cannot leak them. That is the same trait `@derive(http.Api)` uses for declared `fails` errors.

Add the small parsing helper. `std.num.parse_u64` reports malformed text and overflow, and the leading digit check keeps signs and whitespace out.

```blood title="src/main.blood"
fn parse_id(s: str) -> Option<u64> {
    if s.len() == 0u64 { return .None }
    for i in 0..s.len() {
        let b: u8 = s.byte(i)
        if b < '0' || b > '9' { return .None }
    }
    let raw: u64 = std.num.parse_u64(s) catch {
        std.Malformed { .. } => return .None,
        std.Overflow => return .None,
    }
    .Some(raw)
}
```

The `PagesLive` layer produces both JSON and HTML. JSON goes through `Response.json`, which uses `std.Json`. HTML goes through `http.Response.html`, which takes a sealed `html.Html` and sets `text/html; charset=utf-8`. The `html"..."` interpolator escapes values in data context automatically.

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
            _bad => return http.Response.status_json(422u16),
        }
        http.Response.json(201u16, NoteView { id: 1u64, text: draft.text.clone() })
    }
}
```

`PagesLive.create_note` decodes the body explicitly because this is a manual handler. With `@derive(http.Api)`, body decoding, `400`/`422` mapping, and the typed client are generated for you. Here the manual path shows what the derive does: decode, validate, choose a status.

## Middleware as App layers

A middleware layer implements `http.App` and declares `needs { http.App }`. It forwards `routes` to the inner app and wraps `handle`. This is the contract noted in `app.blood`: dispatch always calls `App.handle` after matching, so a wrapper observes `OPTIONS`, `404`, and `405` without compiling the router twice.

A trace layer adds a response header after the inner call:

```blood title="src/main.blood"
layer WithTrace: http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        http.App.routes(mut b)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        let res: http.Response = http.App.handle(mut req)
        res.with_added_header("X-Trace", "web-1")
    }
}
```

A response-shaping layer converts plain-text error answers into the JSON error envelope. `Response.into_json_error` leaves statuses below `400` and non-plain media types alone, keeps `status` and all headers, and rewrites `Response.status(404)` into `{"code":"not_found","message":"Not Found"}` byte for byte the same as `Response.status_json`.

```blood title="src/main.blood"
layer JsonErrors: http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        http.App.routes(mut b)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        let res: http.Response = http.App.handle(mut req)
        res.into_json_error()
    }
}
```

CORS is the same pattern. `http.cors_preflight` intercepts `OPTIONS` with an `Origin` header before the handler runs, and `Request.apply_cors` adds the response headers, including on `404` and `405` answers. This layer follows the `CorsWrapApp` test in `app_tests.blood`.

```blood title="src/main.blood"
layer WithCors(move cfg: http.CorsConfig): http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        http.App.routes(mut b)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if req.cors_preflight(cfg) is .Some(pre) {
            return pre
        }
        let res: http.Response = http.App.handle(mut req)
        req.apply_cors(mut res, cfg)
        res
    }
}
```

Layer order is provider order: the last provided `http.App` is outermost and its `needs { http.App }` resolves to the previous one. Provide inner first, then wrappers:

```blood
provide { PagesLive, WebApp, JsonErrors, WithTrace } {
    // WithTrace -> JsonErrors -> WebApp -> Pages
}
```

Register groups with `RouterBuilder.push_prefix`, `add_prefixed`, and `pop_prefix` instead of repeating prefixes. For example, `b.push_prefix("/api/v1")?`, then `b.add(http.Method.Get, "/notes/{id}", 10u32)?`, then `let _ = b.pop_prefix()`. Prefixes are joined and validated at registration; patterns containing `..` or missing a leading `/` fail with `RouteConflict.InvalidPattern`.

## Test the framework without a socket

The `Pages` service is the seam. A test can provide a stub layer and exercise routing, middleware, JSON error shaping, and `404`/`405` handling with no socket, no database, and no real pages.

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

test "routing, pages, and JSON error shaping run through http.call" {
    provide { FakePages, WebApp, JsonErrors, WithTrace } {
        let home: http.Response = http.call(http.Method.Get, "/")
        assert home.status == 200u16
        assert home.headers.contains("X-Trace: web-1\r\n")
        assert std.bytes.eq(home.body.as_bytes(), "stub home")

        let note: http.Response = http.call(http.Method.Get, "/notes/7")
        assert note.status == 200u16
        assert std.bytes.eq(note.body.as_bytes(), "stub note")

        let missing: http.Response = http.call(http.Method.Get, "/notes/8")
        assert missing.status == 404u16
        assert missing.content_type == "application/json"
        assert std.bytes.eq(missing.body.as_bytes(), "{\"code\":\"not_found\",\"message\":\"Not Found\"}")

        let bad_id: http.Response = http.call(http.Method.Get, "/notes/abc")
        assert bad_id.status == 400u16
        assert std.bytes.eq(bad_id.body.as_bytes(), "{\"code\":\"invalid_id\",\"message\":\"id must be a non-negative integer\"}")

        let wrong_method: http.Response = http.call(http.Method.Delete, "/notes/7")
        assert wrong_method.status == 405u16
        assert wrong_method.headers.contains("Allow: GET, HEAD\r\n")
        assert wrong_method.content_type == "application/json"

        let unknown: http.Response = http.call(http.Method.Get, "/nope")
        assert unknown.status == 404u16
        assert unknown.content_type == "application/json"
    }
}

test "HTML responses escape untrusted header text and CORS wraps 404 and 405" {
    provide { PagesLive, WebApp } {
        let res: http.Response = http.call(
            http.Method.Get,
            "/hello",
            "X-Name: <script>alert(1)</script>\r\n",
            "",
        )
        assert res.status == 200u16
        assert res.content_type == "text/html; charset=utf-8"
        let body: str = std.bytes.to_str(res.body.as_bytes()) ?? ""
        assert std.text.contains(body, "&lt;script&gt;")
    }

    let cfg: http.CorsConfig = http.CorsConfig {
        allow_origins: ["https://app.example"],
        allow_methods: "GET, POST, OPTIONS",
        allow_headers: "X-Name, Content-Type",
    }
    provide { PagesLive, WebApp, WithCors(move cfg) } {
        let pre: http.Response = http.call(
            http.Method.Options,
            "/",
            "Origin: https://app.example\r\nAccess-Control-Request-Method: POST\r\n",
            "",
        )
        assert pre.status == 204u16
        assert pre.headers.contains("Access-Control-Allow-Origin: https://app.example\r\n")
        assert pre.headers.contains("Vary: Origin\r\n")

        let miss: http.Response = http.call(http.Method.Get, "/missing", "Origin: https://app.example\r\n", "")
        assert miss.status == 404u16
        assert miss.headers.contains("Access-Control-Allow-Origin: https://app.example\r\n")
    }
}
```

`http.call` compiles the route table on every call and returns the `Response` directly, which is ideal for framework unit tests. For wire-level tests use `http.call_req(TestReq.get("/hello").header("X-Name", "<script>"), http.Config {})`, which drives the real `Conn`, `Router`, and `HeadGate` pipeline in memory. For a live server, provide the layers and call `http.serve`:

```blood title="src/main.blood"
pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, PagesLive, WebApp, JsonErrors, WithTrace } {
        std.sys.Stdio.eprintln("http://localhost:8080/")
        http.serve(8080)?
    }
}
```

Run `blood check`, then `blood test`, then `blood run`. `curl -i http://localhost:8080/` and `curl -i http://localhost:8080/notes/abc` exercise the HTML and JSON paths.

:::tip Prefer derives for API surfaces
This framework is a teaching and composition layer. For a JSON API you intend to maintain, `@derive(http.Api)` gives you the router, OpenAPI-aware `contract()`, reverse URL building with `Url.of`, a typed client, and the same `http.App` and middleware hooks, without hand-written route ids or parameter parsing. Use a custom framework layer when you need bespoke dispatch, non-derived request shapes, or behavior the derive does not express.
:::

:::trap Pre-alpha API churn and limits
`pkg/http` is pre-alpha and its APIs will change; the package README warns that the TLS and cryptography it uses are early and unaudited. Everything above is client-to-server plain HTTP. Some limits to design around: at most 16 path captures per route; default request head limits of 8 KiB and 32 fields; a default 1 MiB body cap (`Config.max_body`); `404` and `405` are resolved before your `handle`; and a runtime trap in a handler exits the whole server process with status `101` even on a worker pool. Convert untrusted input with fallible operations instead of trapping or wrapping.
:::

:::exercise Add a DELETE route to the framework
Add `DELETE /notes/{id}` to the framework. Add a `remove_note` operation to `Pages`, a `PageError`-failing arm in `WebApp`, and a stub implementation in `FakePages`. Then write a test asserting `204` for a stub success and `404` for the missing case.

:::answer
Register the route with an explicit `http.Response.no_content()` or `http.Response.empty(204u16)` result, and keep the same error-mapping shape as `show_note`.

```blood
// In service Pages:
fn remove_note(ctx: Ctx, id: u64) -> http.Response fails { PageError }

// In WebApp.routes:
b.add(http.Method.Delete, "/notes/{id}", 4u32)?

// In WebApp.handle, add arm 4u32:
4u32 => {
    let .Some(raw) = req.param(0u64) else { return http.Response.status_json(400u16) }
    let .Some(id) = parse_id(raw) else {
        return http.Response.error_json(400u16, "invalid_id", "id must be a non-negative integer")
    }
    let res: http.Response = try {
        Pages.remove_note(ctx, id)?
    } catch {
        err => http.Response.status_json_of(err)
    }
    res
},

// In FakePages:
fn remove_note(_ctx: Ctx, id: u64) -> http.Response fails { PageError } {
    if id == 7u64 { http.Response.no_content() } else { fail PageError.Missing }
}

// Test:
test "DELETE maps success and missing to 204 and 404" {
    provide { FakePages, WebApp, JsonErrors } {
        assert http.call(http.Method.Delete, "/notes/7").status == 204u16
        let missing: http.Response = http.call(http.Method.Delete, "/notes/8")
        assert missing.status == 404u16
        assert missing.content_type == "application/json"
    }
}
```
:::

:::
## What comes next

You now have a framework whose routing, middleware, handlers, and error mapping are all ordinary services you can swap in tests. Continue with [Capstone: Build a JSON API and web service](capstone-json-api.html) to see the derive-driven path on the same `http.App` spine, or [Error handling with ?, ??, catch, and try](error-handling.html) to make failure mapping second nature. The tests and loopback patterns here extend naturally to [Deterministic tests with services and MemFs](deterministic-tests-services.html).
