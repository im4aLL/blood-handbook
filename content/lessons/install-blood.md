Blood 0.0.27 ships as a native compiler, its standard library, and a single `blood` command that creates projects, checks code, runs tests, builds binaries, and serves language intelligence to editors. This lesson takes you from a clean machine to a running, tested program, then shows how to wire up an editor and keep compiler versions under control.

:::trap Pre-alpha software
Blood is early pre-alpha and has no backward compatibility before 1.0. The ownership checker has known gaps, and the cryptography and TLS code is unaudited. Do not use Blood for production systems yet. Windows support is experimental, and some packages are early. Pin a compiler version with `toolchain:` when you need a team or a repository to build identically.
:::

## Platforms and prerequisites

Prebuilt archives cover macOS on Apple Silicon, Linux x86-64, and Linux arm64. Windows x86-64 is native but experimental.

| Platform | What it needs |
|---|---|
| macOS 15+ on Apple Silicon | Xcode Command Line Tools |
| Linux x86-64 | glibc 2.27+, Clang 16+, an Intel Haswell or AMD Zen CPU or newer |
| Linux arm64 | glibc 2.27+, Clang 16+, an AWS Graviton2 or Raspberry Pi 5 CPU or newer |
| Windows 10/11 x86-64 | Experimental. Clang 16+, `lld-link`, Visual Studio C++ Build Tools, and a Windows 10 or 11 SDK. See the [Windows guide](https://github.com/anomalyco/blood/blob/main/docs/windows-bootstrap.md). |

The compiler links and assembles with Clang; set `BLOOD_CC` to point at another `clang` if the default is not the one you want. Linux arm64 builds default to `armv8.2-a` with dot-product instructions and LSE atomics. x86-64 builds target `x86-64-v3` with AVX2, and Apple Silicon builds use `apple-m1`.

For older CPUs, set `BLOOD_CPU=generic` to omit the optional CPU flag on every target. You can also pass a Clang CPU name such as `x86-64-v4` or `apple-m4`, or use `BLOOD_CPU=native` for the machine you are building on. Cross-architecture builds ignore `BLOOD_CPU` except for `generic` and WebAssembly feature switches.

WebAssembly builds additionally need `wasm-ld`. The [target documentation](https://github.com/anomalyco/blood/blob/main/docs/targets.md) lists every `--target` name and triple, including cross-compilation targets.

## Install and verify

On macOS or Linux, install the latest release with the official installer:

```bash title="Terminal"
curl -fsSL https://blood-lang.org/install.sh | sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version
```

The installer detects your host, downloads the matching archive, verifies its SHA-256 checksum against `SHA256SUMS.txt`, extracts it into a staging directory, smoke-runs the staged compiler, and publishes it atomically under `~/.blood`. The layout is a `bin/blood` symlink, a `default` link to the active toolchain, and `toolchains/v0.0.27/` containing `blood` and `std-store/`. Keep `blood` and `std-store` together if you copy an installation.

Add the `export PATH` line to your shell profile (`~/.zshrc`, `~/.bashrc`, or the equivalent) so new terminals find `blood`. The version command starts with `blood 0.0.27` and also prints a short compiler hash and the store vintage. `blood --version --json` returns the same facts as JSON for scripts.

On Windows, download `install.ps1` from the repository or a release and run it from PowerShell 5.1 or 7. It installs under `%LOCALAPPDATA%\Programs\Blood`, adds the `bin` directory to your user `PATH`, and needs no administrator rights. Open a new terminal before running `blood --version`. If there is no prebuilt archive for your release, [build Blood on Windows](https://github.com/anomalyco/blood/blob/main/docs/windows-bootstrap.md).

For a pinned or offline installation, `install.sh` accepts `--version X.Y.Z`, `--root DIR`, `--archive FILE`, and `--checksums FILE`. Run `sh install.sh --help` for the full list.

## Run your first program

Create a package, then run the three commands you will use every day:

```bash title="Terminal"
blood new hello
cd ./hello
blood check
blood test
blood run
blood build hello.main -o ./hello-bin
./hello-bin
```

`blood new hello` creates five files and refuses to overwrite a conflicting scaffold:

- `package.blood`: the package manifest.
- `main.blood`: the program and a test.
- `.gitignore`: ignores build artifacts and the default output binary.
- `.gitattributes`: pins LF line endings.
- `AGENTS.md`: a short pointer for coding agents.

The generated manifest and program are small enough to read in full:

```blood title="package.blood"
Package {
    name: "hello"
    version: "0.1.0"
    entry: "hello.main"
}
```

```blood title="main.blood"
namespace hello

pub fn greet() -> str {
    "hello from hello\n"
}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out(greet())?
}

test "greets" {
    assert greet() == "hello from hello\n"
}
```

`blood check` syncs the files on disk, typechecks them, and checks ownership. On success it prints a clean verdict such as `ok: check` and exits 0. `blood test` discovers the `test "greets"` block in `main.blood`, checks the code it reaches, and runs it. Its summary reports `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, and `refused` counts, prefixed with `ok` when everything passed. Output is compact when piped or run in CI, and formatted for a terminal when interactive.

`blood run` builds a development binary and executes it, printing `hello from hello`. `blood build hello.main -o ./hello-bin` produces a release binary at the path you choose, and running that binary prints the same line. Without `-o`, `blood build` writes a binary named after the entry's last segment, so `hello.main` becomes `hello` beside the manifest; the generated `.gitignore` already ignores it. `blood run` uses a development build by default; pass `--dev` to `blood build` when you want the faster unoptimized build there too.

## Editor setup

Syntax support exists for the major editors, and `blood lsp` provides a language server over stdin and stdout.

| Editor | What you get | Setup |
|---|---|---|
| VS Code, Cursor, Windsurf, VSCodium | Highlighting, auto-closing brackets and quotes, `//` comment toggling, brace indentation; VS Code also has breakpoints | Package the extension from `editors/textmate/README.md`; VS Code also has a debugger setup there |
| Zed | Highlighting, auto-closing, `//` toggling, indentation, outline | Run `zed: install dev extension` and choose `editors/zed/` in a checkout |
| Neovim | Highlighting, folds, indentation, `//` toggling, language server | Install the plugin and parser from `editors/nvim/README.md` |
| Sublime Text | Highlighting | Copy one grammar file from `editors/sublime/README.md` |

The extension sources and setup details live in the [editor support README](https://github.com/anomalyco/blood/blob/main/editors/README.md). `blood lsp` reports errors while you type and answers hover, go to definition, document symbols, and folding. Completion, rename, and find references are not implemented yet. So far only the Neovim instructions show how to start the server in an editor.

## Update, pin, and move across releases

On macOS and Linux, `blood update` downloads the latest stable release, verifies it, and makes it the default. Use `blood update --check` to ask without installing: it exits 0 when you are up to date, paused, or outside the rollout cohort, 1 when an update is available, and 2 on error. `--offline` or `BLOOD_OFFLINE=1` refuses network access. Blood never checks for updates in the background and sends no usage data. Updates apply to managed installs under `~/.blood`; a manually extracted archive must be updated by hand. On Windows, re-run the installer.

To pin a compiler for a project, put the version in `workspace.blood` or a standalone `package.blood`:

```blood title="package.blood"
Package {
    name: "app"
    toolchain: "0.0.27"
}
```

The version has no `v` prefix. When you run a `blood` verb, Blood searches upward for the manifest, switches to the pinned compiler before loading the project, and prompts before downloading a missing version. In a terminal-less environment, set `BLOOD_TOOLCHAIN_AUTO=1` to skip the prompt or expect a refusal. `BLOOD_TOOLCHAIN=X.Y.Z` overrides the pin, and `BLOOD_TOOLCHAIN=local` ignores it.

```bash title="Toolchain commands"
blood toolchain use 0.0.27      # write the pin into the manifest
blood toolchain install 0.0.27  # download a version without switching
blood toolchain default 0.0.27  # point ~/.blood/bin/blood at an installed version
blood toolchain list            # mark the running version with *
```

On Windows, `toolchain install`, on-demand downloads, and `default` are not available yet. When you change a project's compiler pin, run `blood pkg update` so official packages lock against the matching release tag. To migrate source across releases, preview with `blood rewrite --to 0.0.27`, then add `--apply` to write. The [toolchain lesson](toolchain-versions-upgrades.html) covers pins, rewrites, and upgrades in depth.

:::exercise Verify a fresh install

Create a new package called `scratch`, confirm that its test passes, run it, and build a release binary named `scratch-bin`. Then confirm which compiler version is active.

:::answer Show the commands

```bash title="Terminal"
blood --version
blood new scratch
cd ./scratch
blood check
blood test
blood run
blood build scratch.main -o ./scratch-bin
./scratch-bin
```

`blood check` prints a clean verdict, `blood test` reports one passing test, `blood run` and `./scratch-bin` both print `hello from scratch`, and `blood --version` starts with `blood 0.0.27`. The generated test title is `"greets"`, so `blood test -k greets` also works.
:::
:::

## What comes next

You now have a working compiler and a project. Continue with the [toolchain tour](tour-the-toolchain.html) to learn every verb and the store model, then [understand a Blood project](blood-project-layout.html) so manifests, namespaces, tests, and scripts hold no surprises. When you want a complete build from scratch, keep the [command-line capstone](../index.html#capstones) in view.
