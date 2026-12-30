A Blood package is one directory with a `package.blood` manifest. Dependencies can be sibling workspace members, local path folders, Git repositories, or first-party packages fetched from the compiler's own release. A `workspace.blood` at the root groups several packages so one `blood check` or `blood test` covers all of them.

This lesson covers every manifest field you are likely to set, how dependency sources and lockfiles work, the capability and grant system that limits fetched packages, the `blood pkg` commands, offline discovery, workspaces, and publishing a library through Git tags. Once you can write these manifests by hand, adding a dependency is a deliberate choice instead of a guess.

## The package manifest

Only `name` is required. A package can be tiny (`Package { name: "csv" }`) or spell out its entry point, dependencies, test-only dependencies, grants, and capability ceiling.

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

| Field | Meaning |
|---|---|
| `name` | Package identifier, at most 128 ASCII letters, digits, `_`, `-`, or `.`. Each dot-separated segment starts with a letter or `_`, cannot be `_` alone, and must not be a Windows device name. Fetched packages must match `[a-z][a-z0-9_]*`. |
| `version` | Semantic version. Used by scaffolds and Windows PE `VERSIONINFO`; the parts must be at most 65535. |
| `entry` | Default program entry, for example `app.main`. Every `pub fn main()` is a program (`blood run app.tools.main`); `entry` is only the default used when you omit an operand. |
| `deps` | Dependencies available to the package and its tests. |
| `test_deps` | Dependencies available only to tests, such as `verify`. A name cannot appear in both `deps` and `test_deps`. |
| `grants` | Capability and FFI permissions for transitive fetched dependencies. Allowed in a standalone `package.blood` or in `workspace.blood`. |
| `toolchain` | Compiler version pin such as `"0.0.27"`, allowed in a standalone `package.blood` or `workspace.blood`. |
| `caps`, `test_caps` | Capability ceiling for the package and for its tests. Omitted means no local ceiling. |
| `src` | Optional source directory relative to the package directory. Omitted means the package directory itself. |
| `batches` | Explicit load batches with `marks`, `include`, and `exclude` rules. |
| `unloaded` | Paths kept out of ordinary loads, used by fixtures and tools. |
| `trust`, `windows`, `ffi` | Vouched trust level, Windows `VERSIONINFO` strings and icon, and native C sources or libraries. `windows: Windows { icon, product, description, company, copyright }` needs no `ffi` block or `rc.exe`; `icon` is a package-relative `.ico` of at most 64 images and 4 MiB. |

A member listed in `deps` cannot `provide { std.sys.Host }` in its `main`, and its binary-entry `main` cannot declare `needs`, unless the member is at `.` or its name equals or is the longest dot-segment prefix of the root manifest's `entry` (no `-` to `_` folding). Its `entry` is still only a default program. For the directory layout and namespace rules behind these files, see [understand a Blood project](blood-project-layout.html).

## Dependencies and sources

Each `Dep` names a package and optionally selects where it comes from. The `caps` field on `Dep` is a permission ceiling for the dependency; omit it and the dependency gets all capabilities when local and none when fetched.

| Source | Form | Behavior |
|---|---|---|
| Official release | `Dep { name: "regex", source: .Blood }` | Fetches the first-party package at your compiler's `vX.Y.Z` tag. |
| Workspace folder | `Dep { name: "shared", source: .Path { path: "../shared" } }` | Names a workspace folder relative to this package. |
| Workspace member by name | `Dep { name: "shared" }` | Without `source`, Blood finds the workspace member by name. |
| Git repository | `Dep { name: "mylib", source: .Git { url: "...", tag: "v0.1.0" } }` | Takes one of `tag`, `branch`, or `rev`, plus an optional `path` that picks a subfolder. |

`package.lock` pins the contents of every fetched package. Blood verifies entries against the lock and reads them from the read-only per-user package cache (`~/.cache/blood/v1/pkgs`; `%LOCALAPPDATA%\blood\cache\v1\pkgs` on Windows) without copying them into your checkout, refusing any entry that does not match.

`.Blood` always pins the compiler release tag. It refuses an `@ref` suffix, `--tag`, `--branch`, and `--rev`. Between releases, pin a direct dependency to a full lowercase SHA with `.Git { url: "https://github.com/anomalyco/blood.git", rev: "SHA", path: "pkg/http" }`, keeping its `caps` and any `grants`, then run `blood pkg lock`. Sibling packages follow the same pin.

## Capabilities and grants

Capabilities bound what a package may provide, what its `main` functions may need, and what it may pass on to its dependencies. The full set is `.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, and `.Scheduler`.

- `caps: []` allows none; omitting `caps` allows all locally and none when the package is fetched. Tests also get `test_caps`.
- `caps` does not block a caller from passing a service with `needs { std.sys.Env }`. It bounds the package itself.
- `std.perf.now_ns()` needs no `.Clock`, and `dbg` needs no `.Stdio`.
- Set `caps` on every workspace member if you want to limit it. An omitted `caps` allows everything even when its `Dep { caps: [] }` says otherwise.
- For a workspace dependency, your `caps` and its `Dep.caps` must both cover what it declares and passes on. `test_caps` count in `test_deps`.
- Native C code needs `ffi`, `allow_ffi`, or `allow_callbacks`. See `blood guide ffi`.

Fetched packages get no access until you grant it:

- A **direct dependency** gets at most `Dep { caps }`, narrowed further by its own `caps`. A direct dependency cannot have a `Grant`.
- A **transitive dependency** needs a `Grant` naming the chain in `via` and its `source` (`.Blood` or `.Git { url, path? }`), for example `Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }`. Only root grants count. A new chain, a new source, or a wider request needs a new grant.
- `blood pkg add` prints the exact `--caps`, `--allow-ffi`, `--allow-callback`, and `Grant` lines it needs without editing files. Add the printed `Grant`s first, then re-run `blood pkg add` with the printed flags. Alternatively, add both the printed `Dep` and `Grant` snippets by hand and run `blood pkg lock`.

Keep one `Grant` per target, where the target is the last name in `via`, and merge its `caps`, `allow_ffi`, and `allow_callbacks`. Put `grants` in `workspace.blood` for a workspace, or in a standalone `package.blood`. `via` only covers missing capabilities on its final parent and `allow_ffi` along that chain. Fetched packages cannot contribute grants, and their `test_deps` are not fetched.

:::trap Fetched code is untrusted code

`allow_ffi: true` runs trusted native code with all of your program's rights; it is not a sandbox. `ffi.symbols` lists what a package links, so read it first. `allow_callbacks` lists each exact `@export` or `@c_fn` name a fetched package may define. Capability checks still apply to pure Blood code, but native code is outside them.

:::

## Creating packages and using `blood pkg`

Start with `blood new mylib --lib` for a library package (no `entry`, with `lib.blood`), `blood new app` for a program, or `blood new --workspace workspace` for an empty `Workspace { members: [] }`. You can also add a member folder by hand and list it in `members`.

`blood pkg search` reads the built-in first-party catalog offline and works outside any project. The other commands manage dependencies and the lockfile:

```bash title="Terminal"
blood pkg search csv
blood pkg add csv --dry-run
blood pkg add csv
blood pkg add github:owner/repo@v1.0.0
blood pkg add ../local-lib
blood pkg why csv
blood pkg info csv
blood pkg lock
blood pkg fetch
blood pkg update
blood pkg remove csv
```

| Command | Flags and behavior |
|---|---|
| `search [QUERY...]` | Offline catalog search. Omit the query to list everything. |
| `add NAME` | Adds a dependency. Accepts `--name`, `--test`, `--path`, `--hash`, `--caps`, `--allow-ffi`, `--allow-callback IDENT`, `--dry-run`, and `--offline`. A Git URL takes one of `--tag`, `--branch`, or `--rev`. `--dry-run` previews without editing. |
| `remove NAME` | Removes a dependency and prunes grants. Accepts `--test` for a `test_deps` entry and `--dry-run`. |
| `update [NAME]` | Rewrites `package.lock` for all dependencies or one name. Accepts `--dry-run` and `--offline`. |
| `lock` | Regenerates `package.lock`. Accepts `--offline`. |
| `fetch` | Fetches and verifies the packages `package.lock` names. Accepts `--offline`; `--frozen` checks the cache offline. |
| `why NAME` | Explains why a package is in the dependency graph. |
| `info NAME` | Reads `package.lock` and workspace data only; it does not fetch. |

`blood pkg add` prints missing flags and `Grant`s without editing, so a dry run is the safe way to preview a new dependency. `--frozen` and `--offline` keep package work reproducible and network-free.

`blood show` and `blood map` cover `std`, workspace members, and added packages. After adding a package, inspect it with:

```bash title="Terminal"
blood map --docs 'csv.*'
blood map --sig 'csv.*'
blood show --docs csv.Cursor
```

## Workspaces, path dependencies, and publishing

A workspace manifest lists its members. `members` is required; `pkg/*` matches one directory level and `pkg/**` matches all levels. Optional fields are `grants`, `toolchain`, and `default`, which has no effect yet.

```blood title="workspace.blood"
Workspace {
    members: ["app", "libs/*", "shared"]
}
```

Each member has its own `package.blood` and its own namespace. Commands run from the workspace root cover every member unless you name what to check or test. A member can depend on a sibling by name (`Dep { name: "shared" }`) or by path (`Dep { name: "shared", source: .Path { path: "../shared" } }`); the path is relative to the package that names it.

A workspace root can also pin the compiler and hold shared `grants`:

```blood title="workspace.blood"
Workspace {
    members: ["app", "shared"]
    toolchain: "0.0.27"
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
    ]
}
```

There is no central package registry. To publish a library, run `blood new mylib --lib`, push the repository to Git, and tag a release:

```bash title="Terminal"
git tag v0.1.0
git push --tags
```

Other projects then add `github:owner/mylib@v0.1.0`; add `--path` when the library lives in a subfolder. Keep programs such as examples in their own workspace member rather than inside the library package. A `main` in a library package needs its access granted wherever the package is fetched, and one that provides a host layer such as `std.tasks.PoolTasks` is refused there. Blood's own packages lock to `refs/tags/vX.Y.Z`, so run `blood pkg update` after changing the compiler version.

:::exercise Add a workspace member and a local dependency

Create a workspace at `demo`, add a library package `shared` with `blood new shared --lib`, and add an app package `app` that depends on `shared` through a path entry. List the commands and the manifests.

:::answer Show the files and commands

```bash title="Terminal"
blood new --workspace demo
cd ./demo
blood new shared --lib
blood new app
```

```blood title="workspace.blood"
Workspace {
    members: ["app", "shared"]
}
```

```blood title="shared/package.blood"
Package {
    name: "shared"
}
```

```blood title="app/package.blood"
Package {
    name: "app"
    entry: "app.main"
    deps: [Dep { name: "shared", source: .Path { path: "../shared" } }]
}
```

```bash title="Terminal"
blood check
blood test
```

From `demo`, both commands cover every member. The app imports nothing; it calls the library through the qualified namespace path, and `Package { name: "shared" }` plus `namespace shared` in the library file is what makes the name resolve.
:::

:::
## What comes next

You can now write manifests, choose dependency sources, grant capabilities to fetched packages, and organize multi-package workspaces. Next, see what the standard library already gives you in [standard library tour](std-tour.html), then browse the catalog in [first-party packages and libraries](first-party-packages.html). When you need to move a project between compiler releases, [toolchain versions, updates, and rewrites](toolchain-versions-upgrades.html) covers pins, lockfile updates, and migrations.
