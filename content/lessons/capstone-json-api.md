This capstone builds a complete notes JSON API on `pkg/http`: typed handlers generated from a service declaration, a tested in-memory layer, a SQLite-backed layer with migrations, and loopback tests that run without a socket. By the end you will have a runnable server, a route table with precise error semantics, and the judgment to know which parts of `pkg/http` are ready for real traffic and which are still pre-alpha.

The API is small on purpose. Everything you practice here - declaring `fails` errors, mapping them to HTTP statuses through `http.Status`, providing layers at the boundary, and testing with `http.Call.Loopback` - scales directly to larger services. Each snippet is derived from the tested examples in `pkg/http/README.md`, `pkg/http/derive_api_tests.blood`, `pkg/sql/README.md`, and `pkg/sql/sqlite/README.md`.

## Set up the package

Start a project and add the three packages you need: the HTTP server and client, the SQL interface, and the SQLite adapter.

```bash title="Terminal"
blood new notes-api
cd notes-api
blood pkg add http
blood pkg add sql
blood pkg add sql.sqlite
blood pkg lock
```

Each `blood pkg add` changes nothing at first. It prints the `Dep` and `Grant` lines you must approve. Paste the `Dep` entries into `deps` and the `Grant` entries into `grants` in `package.blood`, then run `blood pkg lock`. For this combination the manifest looks like the following. The grants match the package manifests for `http`, `schedule`, `tls`, `tls.io`, and `bsqlite`.

```blood title="package.blood"
Package {
    name: "notes-api"
    entry: "app.main"
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "sql", source: .Blood, caps: [.Clock] }
        Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Random, .Stdio] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
        Grant { via: ["sql.sqlite", "bsqlite"], source: .Blood, caps: [.Clock, .Fs, .Random, .Stdio] }
    ]
}
```

Put the program in `src/main.blood` under `namespace app`, matching the `app.main` entry. If `blood pkg add` prints a slightly different set of grants, use what it prints; the package manifests are the source of truth.

## Model the API as a service

`@derive(http.Api)` turns a `service` declaration into a router, a server `App` layer, a typed client, and route metadata. The data types are ordinary structs with `std.Json`; the error type maps to a status through the `http.Status` trait.

```blood title="src/main.blood"
namespace app

@derive(std.Json, Eq, Show, sql.Row)
struct Note { id: u64, text: str }

@derive(std.Json)
struct Note.Draft { text: str }

enum NoteError { Storage }

impl http.Status for NoteError {
    fn status(_e: Self) -> u16 { 500u16 }
}

@derive(http.Api)
service Notes {
    @http.get(path: "/notes")
    fn list() -> Vec<Note> fails { NoteError }

    @http.get(path: "/notes/{id}")
    fn get(id: u64) -> Note fails { std.NotFound, NoteError }

    @http.post(path: "/notes", status: 201)
    @http.body(note)
    fn add(note: Note.Draft) -> Note fails { NoteError }

    @http.delete(path: "/notes/{id}")
    fn remove(id: u64) -> () fails { std.NotFound, NoteError }
}
```

The `path` captures bind parameters by name, so `{id}` requires an `id` parameter. `@http.body(note)` marks the JSON request body parameter. The `status: 201` key on `@http.post` sets the success status; an operation returning `()` with no explicit status answers `204`, as the `pkg/http` test suite asserts for `DELETE`.

`Note` derives `sql.Row` as well as `std.Json`, so the same struct decodes SQLite rows and encodes JSON. `NoteError.Storage` is deliberately bare: the HTTP answer carries status `500` and no field from the error is encoded, so a database message cannot leak. The built-in `std.NotFound` already implements `http.Status` with `404`.

The generated members live under `Notes.Http`: `Routes` (the route table), `Route` (a route enum), `Url` (reverse URL building), `App` (the server layer), and `Client` (the typed client). You answer the service with a `layer`.

## Answer it with an in-memory layer

The quickest complete server keeps notes in a shared vector behind a mutex. Parameters in Blood borrow by default, so the layer takes the note draft by value but only reads it.

```blood title="src/main.blood"
layer Notes.Memory: Notes {
    let notes: std.sync.Shared<std.sync.Mutex<Vec<Note>>> = std.sync.Shared.new_mutex<Vec<Note>>([])

    fn list() -> Vec<Note> fails { NoteError } {
        std.sync.Shared.with_mutex(notes, { ns => ns.clone() })
    }

    fn get(id: u64) -> Note fails { std.NotFound, NoteError } {
        let found = std.sync.Shared.with_mutex(notes, { ns => ns.find({ n => n.id == id }) })
        found ?? fail std.NotFound {}
    }

    fn add(note: Note.Draft) -> Note fails { NoteError } {
        std.sync.Shared.with_mutex(notes, { mut ns =>
            let made = Note { id: ns.len() + 1u64, text: note.text.clone() }
            ns.push(made.clone())
            made
        })
    }

    fn remove(id: u64) -> () fails { std.NotFound, NoteError } {
        let removed: bool = std.sync.Shared.with_mutex(notes, { mut ns =>
            match ns.find_index({ n => n.id == id }) {
                .Some(i) => {
                    let _ = try {
                        let _ = ns.remove(i)?
                        true
                    } catch {
                        std.NotFound { .. } => false,
                    }
                },
                .None => false,
            }
        })
        if !removed { fail std.NotFound {} }
    }
}

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Notes.Memory, Notes.Http.App } {
        std.sys.Stdio.eprintln("http://localhost:8080/notes")
        http.serve(8080)?
    }
}
```

`std.sys.Host` supplies the network, poller, and clock that `http.serve` and the reactor need in `main`. `http.serve(8080)` listens on `127.0.0.1` only, compiles the routes, and serves the provided `App` layer. The `.clone()` calls are intentional: `with_mutex` holds the lock only while the closure runs, so values that escape it must be owned.

`http.serve` returns `std.sys.IoError` when the socket fails and `http.RouteConflict` when the derived route table cannot compile, both listed in `main`'s `fails`. `blood run` starts the server. In another terminal:

```bash title="Terminal"
curl -i http://localhost:8080/notes
curl -i -X POST http://localhost:8080/notes -H 'Content-Type: application/json' -d '{"text":"buy milk"}'
curl -i http://localhost:8080/notes/1
curl -i -X DELETE http://localhost:8080/notes/1
```

## Test over loopback without a socket

`http.Call.Loopback` hands the generated client's requests directly to the `App`, so the whole request path - routing, parameter extraction, JSON decoding, error mapping - runs in memory.

```blood title="src/main.blood"
test "a note round-trips and a missing note answers 404" {
    provide { Notes.Memory, Notes.Http.App, http.Call.Loopback } {
        let api = Notes.Http.Client { base: "http://local" }
        let made = api.add(Note.Draft { text: "milk" })?
        assert made.id == 1u64 && made.text == "milk"
        assert api.get(made.id)? == made
        assert api.list()?.len() == 1u64
        let _ = api.remove(made.id)?
        assert (try api.get(made.id)) is .Err(ClientError.Response { status: 404u16, kind: ResponseError.Status, .. })
    }
}

test "a body that is not the expected JSON answers 422" {
    provide { Notes.Memory, Notes.Http.App } {
        let res: http.Response = http.call(
            http.Method.Post,
            "/notes",
            "Content-Type: application/json\r\n",
            "{bad",
        )
        assert res.status == 422u16
        assert res.content_type == "application/problem+json"
    }
}
```

Both tests are shaped like the tests in `pkg/http/derive_api_tests.blood`. Run `blood test`. For stricter wire checks, `http.TestServer` and `http.call_req` drive the real HTTP/1.1 connection parser and writer in memory: `TestServer.new()` compiles the app and exposes `get`, `post`, and `call(TestReq)`, and `TestReq.json(value)` encodes a request body and sets `Content-Type`. Use `http.call(method, target, headers, body)` when a `Response` value is enough.

The generated client returns `ClientError.Response { status, kind, .. }` for non-2xx answers, which is why the 404 assertion pattern-matches that variant. A malformed request body never reaches the layer: the generated handler answers `422` with `application/problem+json` before calling your operation.

## Persist notes with SQLite

SQL access is a service, not a global connection. A layer that declares `needs { sql.Db }` runs against whichever database layer is in scope, which keeps the HTTP layer unchanged when you swap storage. `@derive(sql.Row)` matches columns to struct fields by name. Bound values in `sql"..."` strings are sent as parameters and never pasted into SQL text.

```blood title="src/main.blood"
const CREATE_NOTES: str =
    "CREATE TABLE notes(id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL)"

fn migrations() -> Vec<sql.Migration> {
    [sql.Migration { version: 1, name: "create_notes", up: CREATE_NOTES }]
}

layer Notes.Sql: Notes needs { sql.Db } {
    fn list() -> Vec<Note> fails { NoteError } {
        let rows: Vec<Note> = sql"SELECT id, text FROM notes ORDER BY id".query_as<Note>() catch {
            _err => fail NoteError.Storage,
        }
        rows
    }

    fn get(id: u64) -> Note fails { std.NotFound, NoteError } {
        let found: Option<Note> = sql"SELECT id, text FROM notes WHERE id = $id".query_opt<Note>() catch {
            _err => fail NoteError.Storage,
        }
        found ?? fail std.NotFound {}
    }

    fn add(note: Note.Draft) -> Note fails { NoteError } {
        let text: str = note.text.clone()
        let made: Note = sql"INSERT INTO notes(text) VALUES($text) RETURNING id, text".returning_one<Note>() catch {
            _err => fail NoteError.Storage,
        }
        made
    }

    fn remove(id: u64) -> () fails { std.NotFound, NoteError } {
        let changed: i64 = sql"DELETE FROM notes WHERE id = $id".exec() catch {
            _err => fail NoteError.Storage,
        }
        if changed == 0i64 { fail std.NotFound {} }
    }
}
```

Each `sql"..."` call can fail with `sql.Error`. The catch turns every database failure into `NoteError.Storage`, so the client sees `500` and internal details stay on the server. The query helpers used here are the ones documented in `pkg/sql/README.md`: `query_as<T>()` for every row, `query_opt<T>()` for zero or one row, `returning_one<T>()` for an insert result, and `exec()` for the changed-row count.

`sql.sqlite.Memory` and `sql.sqlite.MemoryWith` need `std.sys.Clock` and `std.sys.Random`. In tests you provide them explicitly:

```blood title="src/main.blood"
test "notes persist in SQLite across requests" {
    let migs: Vec<sql.Migration> = migrations()
    provide { std.sys.Clock.Live, std.sys.Random.Live, sql.sqlite.MemoryWith(migrations: migs) } {
        provide { Notes.Sql, Notes.Http.App, http.Call.Loopback } {
            let api = Notes.Http.Client { base: "http://local" }
            let made = api.add(Note.Draft { text: "persisted" })?
            assert api.get(made.id)? == made
            assert api.list()?.len() == 1u64
            let _ = api.remove(made.id)?
            assert (try api.get(made.id)) is .Err(ClientError.Response { status: 404u16, .. })
        }
    }
}
```

For a file-backed server, replace `main` with a version that opens a SQLite file, migrates it once, and provides the SQL layer. `sql.sqlite.Open(path, options)` enables WAL, `foreign_keys = ON`, and `synchronous = NORMAL`, and closes its pool when the `provide` scope exits. Passing `.{}` uses the default options.

```blood title="src/main.blood"
pub fn main() -> u8 {
    provide { std.sys.Host } {
        let code: u8 = try {
            provide { sql.sqlite.Open("notes.db", .{}) } {
                let _ = sql.migrate(migrations())?
                provide { Notes.Sql, Notes.Http.App } {
                    std.sys.Stdio.eprintln("http://localhost:8080/notes")
                    try {
                        http.serve(8080)?
                        0u8
                    } catch {
                        err => {
                            std.sys.Stdio.eprintln("serve failed: ${std.text.show(err)}")
                            1u8
                        }
                    }
                }
            }
        } catch {
            err => {
                std.sys.Stdio.eprintln("startup failed: ${std.text.show(err)}")
                1u8
            }
        }
        code
    }
}
```

`synchronous = NORMAL` can lose the last few commits if the machine loses power. If a commit must survive power loss, run `sql.sqlite.Sqlite.pragma_exec("synchronous = FULL")` after opening; it is slower. `sql.migrate` records each version with a checksum in `schema_migrations` and refuses a changed migration with `MigrationMismatch`, so never edit a version that has already run. Migrations are forward-only and take no parameters; `up` is a script of plain SQL.

| Route | Success | Failure behavior |
| --- | --- | --- |
| `GET /notes` | `200` JSON array, `application/json` | storage failure: `500` |
| `GET /notes/{id}` | `200` JSON `Note` | unknown id: `404`; non-integer id: `404`; storage failure: `500` |
| `POST /notes` | `201` JSON `Note` | invalid JSON or wrong shape: `422` `application/problem+json`; storage failure: `500`; body above the server limit: `413` |
| `DELETE /notes/{id}` | `204` empty body | unknown id: `404`; storage failure: `500` |
| Any path with the wrong method | - | `405` with a canonical `Allow` header |
| Unknown path | - | `404` |

The server's default body limit is `Config.max_body`, 1,048,576 bytes (1 MiB). A longer body is refused with `413` before the handler runs. Request heads are limited to 8 KiB and 32 header fields by default. Tune these through `http.Config` when you construct a server or test; `http.serve` uses defaults.

:::trap TLS and crypto are pre-alpha
`pkg/http` carries a hard warning: the TLS and cryptography it uses are early pre-alpha and unaudited, and their APIs will change. WebSocket handshakes use `std.crypto` even without TLS. This capstone serves plain HTTP on loopback. Do not put this server on the public internet with `pkg/http` TLS and do not treat its cryptography as production-ready.
:::

A runtime trap in a handler, such as an array index out of bounds or an integer overflow in `+`, exits the whole server process with status `101` even on a worker pool. It skips `defer` and graceful drain. Validate untrusted numbers with checked operations (`checked_add` and friends) and return typed failures instead. `NoteError.Storage` and `std.NotFound` are recoverable failures; they stay scoped to one request.

:::exercise Reject a missing note from the client
Extend the loopback test so it proves `DELETE` on an unknown id fails with a `404` client error and that the note list is unchanged. Then explain why the server does not leak a SQL error string.

:::answer
Call `remove` on an id that does not exist, and match the generated client error. The layer converts the zero-row delete into `std.NotFound`, which `impl http.Status` maps to `404`, so the response body never contains database text.

```blood
test "deleting a missing note answers 404" {
    provide { Notes.Memory, Notes.Http.App, http.Call.Loopback } {
        let api = Notes.Http.Client { base: "http://local" }
        assert (try api.remove(99u64)) is .Err(ClientError.Response { status: 404u16, .. })
        assert api.list()?.len() == 0u64
    }
}
```
:::

:::
## What comes next

You have a typed, tested JSON service with two interchangeable storage layers. To see how to compose middleware, request context, and HTML responses around the same primitives, continue with [Capstone: Build a web framework on http primitives](capstone-web-framework.html). To go deeper on the error side, read [Error handling with ?, ??, catch, and try](error-handling.html) and [Services: needs, fails, and provide](services-needs-fails-provide.html); for the package and grant system behind the manifest, see [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
