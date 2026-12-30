Build a notes JSON API on `pkg/http` with `@derive(http.Api)`, an in-memory layer, a SQLite-backed layer with migrations, and socket-free loopback tests.

## 1. Set up the package

```bash title="Terminal"
blood new notes-api
cd notes-api
blood pkg add http
blood pkg add sql
blood pkg add sql.sqlite
blood pkg lock
```

Paste the `Dep` and `Grant` entries printed by `blood pkg add` into `package.blood`:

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

## 2. Model the API as a service

`@derive(http.Api)` generates `Notes.Http`: `Routes`, `Route`, `Url`, `App` (server layer), and `Client` (typed client). `std.NotFound` already implements `http.Status` (`404`); `NoteError.Storage` maps to `500` without leaking internals.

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

`{id}` binds by name; `@http.body(note)` marks the JSON request body; `()` with no `status` returns `204`.

## 3. Implement an in-memory layer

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
                .Some(i) => try { let _ = ns.remove(i)?; true } catch { std.NotFound { .. } => false },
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

`http.serve(8080)` binds `127.0.0.1` only. Smoke-test after `blood run`:

```bash title="Terminal"
curl -i http://localhost:8080/notes
curl -i -X POST http://localhost:8080/notes -H 'Content-Type: application/json' -d '{"text":"buy milk"}'
curl -i http://localhost:8080/notes/1
curl -i -X DELETE http://localhost:8080/notes/1
```

## 4. Test over loopback without a socket

`http.Call.Loopback` routes client calls directly into `App`; `http.call` tests raw status/content-type handling. For wire-level HTTP/1.1 checks, use `http.TestServer` and `http.call_req` with `TestReq.json(value)`.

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

test "bad JSON answers 422" {
    provide { Notes.Memory, Notes.Http.App } {
        let res: http.Response = http.call(
            http.Method.Post, "/notes", "Content-Type: application/json\r\n", "{bad",
        )
        assert res.status == 422u16 && res.content_type == "application/problem+json"
    }
}
```

## 5. Swap in SQLite storage

`Notes.Sql` depends on `sql.Db`, so the HTTP layer stays unchanged. Values interpolated in `sql"..."` are sent as bound parameters.

```blood title="src/main.blood"
const CREATE_NOTES: str =
    "CREATE TABLE notes(id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL)"

fn migrations() -> Vec<sql.Migration> {
    [sql.Migration { version: 1, name: "create_notes", up: CREATE_NOTES }]
}

layer Notes.Sql: Notes needs { sql.Db } {
    fn list() -> Vec<Note> fails { NoteError } {
        sql"SELECT id, text FROM notes ORDER BY id".query_as<Note>() catch { _ => fail NoteError.Storage }
    }

    fn get(id: u64) -> Note fails { std.NotFound, NoteError } {
        let found = sql"SELECT id, text FROM notes WHERE id = $id".query_opt<Note>() catch { _ => fail NoteError.Storage }
        found ?? fail std.NotFound {}
    }

    fn add(note: Note.Draft) -> Note fails { NoteError } {
        let text: str = note.text.clone()
        sql"INSERT INTO notes(text) VALUES($text) RETURNING id, text".returning_one<Note>() catch { _ => fail NoteError.Storage }
    }

    fn remove(id: u64) -> () fails { std.NotFound, NoteError } {
        let changed = sql"DELETE FROM notes WHERE id = $id".exec() catch { _ => fail NoteError.Storage }
        if changed == 0i64 { fail std.NotFound {} }
    }
}
```

Test against in-memory SQLite (`sql.sqlite.MemoryWith` needs `Clock` and `Random`):

```blood title="src/main.blood"
test "notes persist in SQLite across requests" {
    let migs: Vec<sql.Migration> = migrations()
    provide { std.sys.Clock.Live, std.sys.Random.Live, sql.sqlite.MemoryWith(migrations: migs) } {
        provide { Notes.Sql, Notes.Http.App, http.Call.Loopback } {
            let api = Notes.Http.Client { base: "http://local" }
            let made = api.add(Note.Draft { text: "persisted" })?
            assert api.get(made.id)? == made && api.list()?.len() == 1u64
            let _ = api.remove(made.id)?
            assert (try api.get(made.id)) is .Err(ClientError.Response { status: 404u16, .. })
        }
    }
}
```

For a file-backed server, open SQLite with `sql.sqlite.Open("notes.db", .{})` (enables WAL, `foreign_keys = ON`, `synchronous = NORMAL`; never edit an applied migration or `sql.migrate` fails `MigrationMismatch`):

```blood title="src/main.blood"
pub fn main() -> u8 {
    provide { std.sys.Host } {
        try {
            provide { sql.sqlite.Open("notes.db", .{}) } {
                let _ = sql.migrate(migrations())?
                provide { Notes.Sql, Notes.Http.App } {
                    std.sys.Stdio.eprintln("http://localhost:8080/notes")
                    try {
                        http.serve(8080)?
                        0u8
                    } catch {
                        err => { std.sys.Stdio.eprintln("serve failed: ${std.text.show(err)}"); 1u8 }
                    }
                }
            }
        } catch {
            err => { std.sys.Stdio.eprintln("startup failed: ${std.text.show(err)}"); 1u8 }
        }
    }
}
```

## Route contract and limits

| Route | Success | Failure behavior |
|---|---|---|
| `GET /notes` | `200` JSON array | storage: `500` |
| `GET /notes/{id}` | `200` JSON `Note` | missing / non-int id: `404`; storage: `500` |
| `POST /notes` | `201` JSON `Note` | bad JSON: `422` `application/problem+json`; > 1 MiB (`Config.max_body`): `413`; storage: `500` |
| `DELETE /notes/{id}` | `204` empty body | missing: `404`; storage: `500` |
| Wrong method / unknown path | - | `405` with `Allow` / `404` |

Default head limits: 8 KiB, 32 fields. For power-loss durability, call `sql.sqlite.Sqlite.pragma_exec("synchronous = FULL")`.

:::trap TLS and crypto are pre-alpha
`pkg/http` TLS and `std.crypto` are unaudited and will change. Serve plain HTTP on loopback only, and use checked arithmetic in handlers because a trap exits the process with status `101`.
:::

:::exercise Reject a missing note from the client
Prove `DELETE` on an unknown id fails with `404` and leaves the list unchanged.

:::answer
```blood
test "deleting a missing note answers 404" {
    provide { Notes.Memory, Notes.Http.App, http.Call.Loopback } {
        let api = Notes.Http.Client { base: "http://local" }
        assert (try api.remove(99u64)) is .Err(ClientError.Response { status: 404u16, .. })
        assert api.list()?.len() == 0u64
    }
}
```
The layer converts a zero-row delete to `std.NotFound` (`404` via `http.Status`), so no SQL error text leaks.
:::
:::

## What comes next

Continue with [Capstone: Build a web framework on http primitives](capstone-web-framework.html), [Error handling with ?, ??, catch, and try](error-handling.html), [Services: needs, fails, and provide](services-needs-fails-provide.html), or [Packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
