A Blood project has very little ceremony: one `package.blood` manifest, `.blood` source files, and optional sibling test files. Multi-package work adds a `workspace.blood`. There are no imports to wire up, no `src` folder unless you choose one, and no store directory inside the project. Once you know where each kind of code belongs, every project you create has the same predictable shape.

This lesson walks through the manifest fields, how namespaces map across files, entry points, tests, libraries, workspaces, the cache, and single-file scripts.

## The package manifest

`blood new hello` generates the smallest useful manifest: `name`, `version`, and `entry`. Only `name` is required.

```blood title="package.blood"
Package {
    name: "hello"
    version: "0.1.0"
    entry: "hello.main"
}
```

| Field | Meaning |
|---|---|
| `name` | Package identifier, up to 128 ASCII letters, digits, `_`, `-`, or `.`. Its dot-separated segments start with a letter or `_`, cannot be `_` alone, and must not be a Windows device name. Fetched packages must match `[a-z][a-z0-9_]*`. |
| `version` | Semantic version. Used by `blood new` scaffolds and Windows PE `VERSIONINFO`; optional. |
| `entry` | Default program entry, for example `app.main`. `blood run` and `blood build` use it when you omit an entry operand. |
| `deps` | Local or fetched dependencies, each `Dep { name, source, caps?, ... }`. |
| `test_deps` | Dependencies available only to tests, such as `verify`. A name cannot appear in both `deps` and `test_deps`. |
| `grants` | Capability and FFI permissions for transitive fetched dependencies. Allowed in a standalone package or `workspace.blood`. |
| `toolchain` | Compiler version pin such as `"0.0.27"`, allowed in a standalone `package.blood` or `workspace.blood`. |
| `src` | Optional source directory relative to the package directory. Omitted means the package directory itself; `src: "src"` confines the package's source walk to that subdirectory. |
| `caps`, `test_caps` | Optional capability ceiling for the package and its tests. Omitted means no ceiling locally. |
| `batches` | Optional explicit load batches with `marks`, `include`, and `exclude` rules. |
| `unloaded` | Paths kept out of ordinary loads, used by fixtures and tools. |
| `trust`, `windows`, `ffi` | Compiler and platform details: trust level for vouched packages, Windows `VERSIONINFO`, and native C sources or libraries. |

A fuller manifest names filesystem-backed and fetched dependencies, plus grants for a transitive package:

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
    ]
}
```

A `source` selects where a dependency comes from: `.Blood` fetches the package at your compiler's `vX.Y.Z` tag, `.Path { path: "../shared" }` names a workspace folder relative to the package, and `.Git { url, tag | branch | rev, path? }` names a repository and optional subfolder. Omitting `source` finds a workspace member by name. `package.lock` pins the exact contents of fetched packages. Local packages in a workspace do not need `caps`; set `caps` on every workspace member when you want to limit what it may provide or grant. Run `blood guide packages` for the offline manifest card, and see the [packages lesson](packages-dependencies-workspaces.html) for capabilities, grants, and lockfiles in depth.

## Namespaces and files

Each `.blood` file belongs to one package. Inside a file, `namespace a.b` applies until the next `namespace` line or the end of the file, so one file can hold several namespace blocks. There are no `import` statements. To name code from another file, namespace, or package, use its qualified dot path such as `shop.cart.Line` or `std.text.join`, or a bare `@prelude` name such as `Vec`, `Option`, or `Result`.

Files live at the package root by default. A deeper folder does not create a package or namespace on its own; the namespace comes from the `namespace` line inside the file. The `src` field lets a package keep its sources in a subfolder, for example when C sources or other files must stay out of the package root. A typical single package looks like this:

```text title="Project layout"
hello/
  package.blood
  main.blood
  main_tests.blood
  .gitignore
  .gitattributes
  AGENTS.md
```

Libraries often stay flat at the package root instead of using `src/`; nested packages get their own folder and `package.blood` only at a real boundary such as a capability, FFI, architecture, or driver split.

## Entry points and tests

Every `pub fn main()` is a program. The `entry` field selects the default one, so `blood run` and `blood build` work without an entry operand. Other programs in the same workspace are reachable by name, for example `blood run shop.tools.main`. A `main` returns `()` or a `u8` exit status, and it can declare `needs` and `fails` like any other function. Package entry points and tests wire services with `provide { ... }`, while helpers declare only the narrow services they need.

Tests can sit in three places:

- An inline `test "name" { ... }` block beside the code it tests, as in the generated `main.blood`.
- A sibling `foo_tests.blood` file, where `foo.blood` is the file under test.
- A sibling `foo_spec.blood`, a `tests.blood` file, or an inline test inside a library file.

A test file without an explicit `batches` entry gets its own batch, which builds skip and tests include, so shipping a binary does not carry test code. A sibling test file in the same package may use `provide` and `?`. Put test-only dependencies such as `verify` in `test_deps`, not `deps`.

```blood title="main_tests.blood"
namespace hello

test "greets from a sibling file" {
    assert greet() == "hello from hello\n"
}
```

That test calls `greet` from the generated `main.blood` in the same namespace and package. Running `blood test` discovers both inline tests and sibling test files automatically.

## Libraries and workspaces

`blood new mylib --lib` scaffolds a library. It writes a manifest without `entry`, a `lib.blood` with one public function and one test, plus `.gitignore`, `.gitattributes`, and `AGENTS.md`. Libraries expose `pub` functions, types, and constructors; consumers add the package through a workspace member entry, a path dependency, or a Git dependency.

```blood title="lib.blood"
namespace mylib

pub fn greet() -> str {
    "hello from mylib\n"
}

test "greets" {
    assert greet() == "hello from mylib\n"
}
```

A workspace groups packages under one root:

```bash title="Terminal"
blood new --workspace workspace
cd ./workspace
blood new app
```

`blood new --workspace` writes `workspace.blood` with an empty member list:

```blood title="workspace.blood"
Workspace {
    members: []
}
```

Add `"app"` (or a glob) to `members`, then run `blood check` and `blood test` from the workspace root. `members` is required; `pkg/*` matches one level and `pkg/**` matches all levels. Optional workspace fields are `grants`, `toolchain`, and `default` (which has no effect yet). Commands from the root cover every member unless you name a target. Each member still has its own `package.blood` and its own namespace.

## Cache, single-file scripts, and dot paths

Blood keeps its cache outside your project. The default is `~/.cache/blood` (`$XDG_CACHE_HOME/blood` when set; `%LOCALAPPDATA%\blood\cache` on Windows), and `BLOOD_CACHE_DIR` overrides it. The cache holds workspace stores, compiled code, downloaded packages, and toolchain scratch data, and `blood cache prune` trims rebuildable entries. Projects do not contain a `.blood` store directory; the `.blood/` entry in the generated `.gitignore` is only for legacy artifacts.

For a quick program that uses only `std` and no project packages, skip the package entirely:

```blood title="hello.blood"
namespace demo

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("hello from a script\n")?
}
```

```bash title="Terminal"
blood run hello.blood -- first second
```

`blood run FILE.blood` compiles and runs an isolated script with `std` available and additions from `--` passed as arguments. The script has a 16 MiB source limit, and it cannot use packages from a `pkg/` directory. Outside a package, a script without a `namespace` line gets the default namespace `script`. Inside a package that has no `src:`, a script must declare a `namespace`, be marked `unloaded`, or live in its own package with a `package.blood`; otherwise its files would collide with the package's ordinary source walk. Scripts still follow the dot-path rule: there are no imports, so `std` items use paths like `std.text.join` and prelude names such as `Vec` or `Option` resolve bare.

:::tip Where does a file belong?

Put code in the package root with an explicit `namespace` header. Create a nested package only when a folder needs its own manifest, dependencies, capabilities, or build boundary. Avoid a `src/` folder for ordinary libraries; use it when files must be separated from package metadata or C sources.

:::

:::exercise Add a file and a sibling test

In the generated `hello` package, add `math.blood` with `pub fn double(n: u64) -> u64` in namespace `hello`, then add `math_tests.blood` with a test for it and run only that package's tests.

:::answer Show the files and command

```blood title="math.blood"
namespace hello

pub fn double(n: u64) -> u64 {
    n * 2
}
```

```blood title="math_tests.blood"
namespace hello

test "doubles" {
    assert double(21) == 42
}
```

```bash title="Terminal"
blood test
```

Both the inline `greets` test and the sibling `doubles` test run. `math_tests.blood` is in the same package and namespace, so it calls `double` by its bare name; `blood test math_tests.blood` narrows the run to that file.
:::

:::
## What comes next

You now know every file and manifest field a Blood project uses, how namespaces and tests map to files, and when to reach for a library, workspace, or single-file script. Next, learn the precise rules for [files, namespaces, and visibility](files-namespaces-visibility.html), then move on to [values, types, and variables](values-types-variables.html). When you want to put these pieces together, the [command-line capstone](capstone-cli.html) builds a full project end to end.
