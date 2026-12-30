A Blood package is a directory with a `package.blood` manifest. A `workspace.blood` groups multiple packages so one `blood check` or `blood test` covers them all.

## The package manifest

```blood title="package.blood"
Package {
    name: "shop"
    version: "0.1.0"
    entry: "shop.main"
    deps: [
        Dep { name: "regex", source: .Blood }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    test_deps: [Dep { name: "verify", source: .Blood }]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

Only `name` is required (`Package { name: "csv" }`).

| Field | Meaning |
|---|---|
| `name` | Package ID (<=128 ASCII letters, digits, `_`, `-`, `.`; fetched: `[a-z][a-z0-9_]*`). |
| `version` | Semantic version (parts <=65535). |
| `entry` | Default entry for `blood run` (e.g. `app.main`). |
| `deps` / `test_deps` | Runtime/test deps vs test-only deps (names cannot overlap). |
| `grants` | Permissions for transitive fetched deps (in standalone `package.blood` or `workspace.blood`). |
| `toolchain` | Compiler pin like `"0.0.27"`. |
| `caps`, `test_caps` | Capability ceiling (omitted = unlimited locally, none when fetched). |
| `src` | Optional relative source directory (default: package root). |
| `batches`, `unloaded` | Explicit load batches; paths excluded from ordinary loads. |
| `trust`, `windows`, `ffi` | Trust level, Windows PE `VERSIONINFO`/icon (`.ico` <=64 images, 4 MiB), native C sources/libs. |

- Members in `deps` cannot `provide { std.sys.Host }` or declare `needs` on `main` unless at `.` or matching the root `entry` prefix. See [understand a Blood project](blood-project-layout.html).

## Dependencies and sources

| Source | Form |
|---|---|
| Official release (`vX.Y.Z`) | `Dep { name: "regex", source: .Blood }` |
| Workspace folder | `Dep { name: "shared", source: .Path { path: "../shared" } }` |
| Workspace member by name | `Dep { name: "shared" }` |
| Git repo (`tag`, `branch`, or `rev`; optional `path`) | `Dep { name: "mylib", source: .Git { url: "...", tag: "v0.1.0" } }` |

- `package.lock` pins fetched packages in the read-only cache (`~/.cache/blood/v1/pkgs`; `%LOCALAPPDATA%\blood\cache\v1\pkgs` on Windows).
- `.Blood` always pins the compiler release tag (no `@ref`, `--tag`, `--branch`, `--rev`). Between releases, pin a direct dep to a full lowercase SHA via `.Git { url: "https://github.com/anomalyco/blood.git", rev: "SHA", path: "pkg/http" }`.

## Capabilities and grants

Capabilities: `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, `.Scheduler`.

- `caps: []` allows none. `std.perf.now_ns()` needs no `.Clock`; `dbg` needs no `.Stdio`.
- Direct fetched deps get at most `Dep { caps }` narrowed by their own `caps` (no `Grant` on direct deps).
- Transitive fetched deps need a root `Grant` matching `via` and `source` (one `Grant` per target, merged).
- `blood pkg add` prints missing `--caps`, `--allow-ffi`, `--allow-callback`, and `Grant` snippets without editing files.
- Native C access uses `ffi`, `allow_ffi`, or `allow_callbacks` (see `blood guide ffi`).

:::trap Fetched code is untrusted code
`allow_ffi: true` runs native C code with full process rights, outside Blood capability checks. Inspect `ffi.symbols` and exact `allow_callbacks` names before enabling it.
:::

## Creating packages and `blood pkg`

```bash title="Terminal"
blood pkg search csv
blood pkg add csv --dry-run
blood pkg add csv
blood pkg add github:owner/repo@v1.0.0
blood pkg add ../local-lib
blood pkg lock
blood pkg fetch --frozen
blood pkg update
blood pkg remove csv
```

| Command | Behavior |
|---|---|
| `search [QUERY...]` | Offline catalog search. |
| `add NAME` | Add dep (`--name`, `--test`, `--path`, `--hash`, `--caps`, `--allow-ffi`, `--allow-callback`, `--tag`/`--branch`/`--rev`, `--dry-run`, `--offline`). |
| `remove NAME` | Remove dep and prune grants (`--test`, `--dry-run`). |
| `update [NAME]` | Rewrite `package.lock` (`--dry-run`, `--offline`). |
| `lock` | Regenerate `package.lock` (`--offline`). |
| `fetch` | Download & verify locked packages (`--offline`, `--frozen`). |
| `why NAME` / `info NAME` | Explain graph membership / inspect lock & workspace offline. |

- Inspect APIs after adding: `blood map --docs 'csv.*'`, `blood map --sig 'csv.*'`, `blood show --docs csv.Cursor`.

## Workspaces and publishing

```blood title="workspace.blood"
Workspace {
    members: ["app", "libs/*", "shared"]
    toolchain: "0.0.27"
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
    ]
}
```

- `pkg/*` matches one level; `pkg/**` matches all levels. Run `blood check`/`blood test` from root to cover all members.
- No central registry: scaffold with `blood new mylib --lib`, push to Git, run `git tag v0.1.0 && git push --tags`, and consumers run `blood pkg add github:owner/mylib@v0.1.0` (plus `--path` for subfolders).
- Run `blood pkg update` after upgrading the compiler.

:::exercise Add a workspace member and local dependency
Create workspace `demo`, library `shared`, and app `app` depending on `shared` via `.Path`. Show the commands and manifests.

:::answer Show the files and commands
```bash title="Terminal"
blood new --workspace demo
cd ./demo
blood new shared --lib
blood new app
```

```blood title="workspace.blood"
Workspace { members: ["app", "shared"] }
```

```blood title="shared/package.blood"
Package { name: "shared" }
```

```blood title="app/package.blood"
Package {
    name: "app"
    entry: "app.main"
    deps: [Dep { name: "shared", source: .Path { path: "../shared" } }]
}
```

Run `blood check` and `blood test` from `demo`. No imports needed; `app` calls `shared.*` by namespace.
:::
:::

## What comes next

Next: [standard library tour](std-tour.html), [first-party packages and libraries](first-party-packages.html), and [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html).
