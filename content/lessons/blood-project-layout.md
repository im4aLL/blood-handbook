A Blood project needs only `package.blood` and `.blood` files, with optional `*_tests.blood` siblings and `workspace.blood` for multi-package repos. There are no imports and no `.blood/` store folder inside the project.

## The package manifest

```blood title="package.blood"
Package {
    name: "hello"
    version: "0.1.0"
    entry: "hello.main"
}
```

With dependencies and transitive grants:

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

| Field | Purpose |
|---|---|
| `name` | Required. Up to 128 ASCII chars (`_`, `-`, `.`); segments start with letter/`_`, no Windows device names; fetched pkgs match `[a-z][a-z0-9_]*`. |
| `version` | Optional semver (scaffolds, Windows PE `VERSIONINFO`). |
| `entry` | Default entry for `blood run` / `blood build` (e.g. `app.main`). |
| `deps` | `Dep { name, source, caps?, ... }`. |
| `test_deps` | Test-only deps (e.g. `verify`); must not overlap `deps`. |
| `grants` | Transitive cap/FFI permissions (standalone `package.blood` or `workspace.blood`). |
| `toolchain` | Compiler pin like `"0.0.27"` (standalone or workspace). |
| `src` | Optional source dir relative to package (default: package root). |
| `caps`, `test_caps` | Optional capability ceiling for package and tests. |
| `batches`, `unloaded` | Explicit load batches (`marks`, `include`, `exclude`); excluded fixture paths. |
| `trust`, `windows`, `ffi` | Vouched trust level, Windows `VERSIONINFO`, native C sources/libs. |

- **`source` kinds:** `.Blood` (matches compiler `vX.Y.Z` tag), `.Path { path: "../shared" }`, `.Git { url, tag | branch | rev, path? }`, or omitted (workspace member).
- Run `blood guide packages` or see [packages, dependencies, and workspaces](packages-dependencies-workspaces.html).

## Namespaces and files

```text title="Project layout"
hello/
  package.blood
  main.blood
  main_tests.blood
  .gitignore
  .gitattributes
  AGENTS.md
```

- Each `.blood` file belongs to one package. `namespace a.b` applies until the next `namespace` line or EOF; folders do not create namespaces.
- No `import` statements: reference items by dot path (`shop.cart.Line`, `std.text.join`) or bare `@prelude` names (`Vec`, `Option`, `Result`).
- Keep libraries flat at the package root; add `src/` only to separate code from metadata or C sources.

## Entry points and tests

```blood title="main_tests.blood"
namespace hello

test "greets from a sibling file" {
    assert greet() == "hello from hello\n"
}
```

- Any `pub fn main()` is a program returning `()` or `u8` (may declare `needs`/`fails`). Run non-default entries by name (`blood run shop.tools.main`).
- Test locations: inline `test "name" { ... }`, sibling `foo_tests.blood` / `foo_spec.blood`, or `tests.blood`.
- Test files without `batches` get their own batch (excluded from builds). Same-package tests may use `provide` and `?`.

## Libraries and workspaces

```bash title="Terminal"
blood new mylib --lib                  # writes package.blood (no entry) + lib.blood
blood new --workspace workspace && cd ./workspace
blood new app
```

```blood title="workspace.blood"
Workspace {
    members: ["app"]                   // supports pkg/* and pkg/** globs
}
```

- Optional workspace fields: `grants`, `toolchain`, and `default` (no effect yet).
- Commands from the workspace root cover every member unless narrowed to a target.

## Cache and single-file scripts

```blood title="hello.blood"
namespace demo

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("hello from a script\n")?
}
```

```bash title="Terminal"
blood run hello.blood -- first second
```

- Cache lives outside the repo at `~/.cache/blood` (`$XDG_CACHE_HOME/blood`; `%LOCALAPPDATA%\blood\cache` on Windows); override with `BLOOD_CACHE_DIR`.
- Standalone scripts: `std` only (no `pkg/` deps), 16 MiB limit, default namespace `script` outside a package. Inside a package without `src:`, declare a `namespace`, mark `unloaded`, or give it a `package.blood`.

:::tip Where does a file belong?
Put code in the package root with an explicit `namespace` header. Create a nested package only for a real manifest, capability, FFI, or build boundary.
:::

:::exercise Add a file and a sibling test
In `hello`, add `math.blood` with `pub fn double(n: u64) -> u64` in namespace `hello`, plus `math_tests.blood` testing it, and run tests.

:::answer Show the files and command
```blood title="math.blood"
namespace hello

pub fn double(n: u64) -> u64 { n * 2 }
```

```blood title="math_tests.blood"
namespace hello

test "doubles" {
    assert double(21) == 42
}
```

```bash title="Terminal"
blood test                             # runs greets + doubles
blood test math_tests.blood            # runs only math_tests.blood
```
:::
:::

## Next

Continue with [files, namespaces, and visibility](files-namespaces-visibility.html), [values, types, and variables](values-types-variables.html), or the [command-line capstone](capstone-cli.html).
