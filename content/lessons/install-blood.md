Blood 0.0.27 ships a single `blood` binary with the native compiler, standard library, test runner, and language server. Install it, run your first project, wire up an editor, and pin compiler versions.

:::trap Pre-alpha software
No backward compatibility before 1.0; the ownership checker has known gaps and crypto/TLS are unaudited. Pin `toolchain:` for reproducible builds and avoid production use.
:::

## Platforms and prerequisites

| Platform | Requirements |
|---|---|
| macOS 15+ (Apple Silicon) | Xcode Command Line Tools |
| Linux x86-64 | glibc 2.27+, Clang 16+, Haswell / Zen or newer |
| Linux arm64 | glibc 2.27+, Clang 16+, Graviton2 / Pi 5 or newer |
| Windows 10/11 x86-64 | Experimental. Clang 16+, `lld-link`, VS C++ Build Tools, Win 10/11 SDK ([Windows guide](https://github.com/anomalyco/blood/blob/main/docs/windows-bootstrap.md)) |

- Override Clang with `BLOOD_CC`.
- Default CPUs: `x86-64-v3`, `armv8.2-a` (dotprod + LSE), `apple-m1`. Use `BLOOD_CPU=generic`, `native`, or a Clang CPU name (cross-arch ignores all except `generic` and Wasm flags).
- WebAssembly needs `wasm-ld`. See [target docs](https://github.com/anomalyco/blood/blob/main/docs/targets.md) for `--target` triples.

## Install and verify

```bash title="macOS / Linux"
curl -fsSL https://blood-lang.org/install.sh | sh
export PATH="$HOME/.blood/bin:$PATH"   # add to ~/.zshrc or ~/.bashrc
blood --version                        # blood 0.0.27 (+ hash, store vintage)
blood --version --json                 # JSON for scripts
```

- Verifies SHA-256 against `SHA256SUMS.txt` and installs atomically under `~/.blood/` (`bin/blood`, `default`, `toolchains/v0.0.27/{blood,std-store}`). Keep `blood` and `std-store/` together.
- Pinned or offline installs: `install.sh` accepts `--version X.Y.Z`, `--root DIR`, `--archive FILE`, `--checksums FILE` (`sh install.sh --help`).
- Windows: run `install.ps1` from PowerShell 5.1/7 (installs to `%LOCALAPPDATA%\Programs\Blood`, updates user `PATH`, no admin), or [build on Windows](https://github.com/anomalyco/blood/blob/main/docs/windows-bootstrap.md).

## Run your first program

```bash title="Terminal"
blood new hello && cd ./hello
blood check                            # ok: check
blood test                             # ok (1 passed)
blood run                              # hello from hello
blood build hello.main -o ./hello-bin  # release binary (-O3)
./hello-bin                            # hello from hello
```

`blood new hello` creates `package.blood`, `main.blood`, `.gitignore`, `.gitattributes`, and `AGENTS.md`:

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

- `blood run` uses a dev build by default; pass `--dev` to `blood build` for unoptimized output.
- Without `-o`, `blood build hello.main` writes `./hello` beside the manifest (already in `.gitignore`).
- `blood test` reports `listed`, `picked`, `executed`, `passed`, `failed`, `skipped`, and `refused`. Output is compact when piped or in CI.

## Editor setup

| Editor | Features | Setup |
|---|---|---|
| VS Code, Cursor, Windsurf, VSCodium | Highlighting, auto-close, `//`, indentation; VS Code breakpoints | `editors/textmate/README.md` |
| Zed | Highlighting, auto-close, `//`, indentation, outline | `zed: install dev extension` on `editors/zed/` |
| Neovim | Highlighting, folds, indentation, `//`, `blood lsp` | `editors/nvim/README.md` |
| Sublime Text | Highlighting | `editors/sublime/README.md` |

- `blood lsp` (stdin/stdout) provides diagnostics, hover, go to definition, symbols, and folding. Completion, rename, and find references are not yet implemented.
- Full details: [editor support README](https://github.com/anomalyco/blood/blob/main/editors/README.md).

## Update, pin, and move across releases

```bash title="Update & toolchain commands"
blood update --check            # exit 0 current/paused, 1 available, 2 error
blood update                    # install latest stable into ~/.blood
blood toolchain use 0.0.27      # write toolchain: pin into manifest
blood toolchain install 0.0.27  # download without switching
blood toolchain default 0.0.27  # point ~/.blood/bin/blood at version
blood toolchain list            # * marks running version
```

```blood title="package.blood"
Package {
    name: "app"
    toolchain: "0.0.27"         // no 'v' prefix
}
```

- `BLOOD_TOOLCHAIN=X.Y.Z` overrides the pin; `BLOOD_TOOLCHAIN=local` ignores it; `BLOOD_TOOLCHAIN_AUTO=1` skips download prompts in CI.
- `--offline` / `BLOOD_OFFLINE=1` disables network access. No background checks or telemetry.
- Windows lacks `toolchain install`, auto-downloads, and `default`; re-run `install.ps1` to update.
- After bumping a pin, run `blood pkg update` and preview migrations with `blood rewrite --to 0.0.27` (add `--apply` to write). See the [toolchain lesson](toolchain-versions-upgrades.html).

:::exercise Verify a fresh install
Create a package called `scratch`, run its checks and tests, execute it, build `./scratch-bin`, and verify the active compiler version.

:::answer Show the commands
```bash title="Terminal"
blood --version                        # blood 0.0.27 ...
blood new scratch && cd ./scratch
blood check                            # ok: check
blood test -k greets                   # 1 passed
blood run                              # hello from scratch
blood build scratch.main -o ./scratch-bin
./scratch-bin                          # hello from scratch
```
:::
:::

## Next

Continue with [tour the toolchain](tour-the-toolchain.html), [understand a Blood project](blood-project-layout.html), or the [command-line capstone](../index.html#capstones).
