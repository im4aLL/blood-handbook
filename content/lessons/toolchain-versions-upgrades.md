Blood is pre-alpha and makes no backward-compatibility promise before 1.0, so compiler versions are part of a project's build contract. The toolchain can update itself, download the version a project pins, and migrate source between releases, but it never runs those steps behind your back. `blood` sends no usage data and never checks for updates by itself.

This lesson covers updating the compiler, pinning a version in a manifest, reading the migrations shipped with a release (`UPGRADE.md`, `api-diff.txt`, and `to-*.blood`), keeping `package.lock` in step, previewing and applying `blood rewrite`, and the environment variables that control repositories, caches, offline runs, and automatic downloads.

## Updating the compiler

On macOS and Linux, `blood update` installs the latest release and makes it the default. It updates only `~/.blood/toolchains/`, prints `UPGRADE.md` when the release includes one, and leaves an existing `toolchain:` pin in your project untouched. Check first when you want to know whether a new release exists without changing anything:

```bash title="Terminal"
blood --version
blood update --check
blood update
```

`blood update --check` exits 0 when the compiler is current, when a rollout is paused, or when this install is outside the rollout, 1 when an update is available, and 2 on an error. `--offline`, or `BLOOD_OFFLINE=1`, exits 2. `blood update` also accepts `--json`.

On Windows, `blood update` prints the `install.ps1` steps instead of installing. Run the installer again for the new version; see the install lesson for the Windows archive layout.

:::note No telemetry, no background checks

Blood never contacts a release server unless you run a command that asks it to (`blood update`, a toolchain download, `blood pkg` without `--offline`). Nothing runs on a timer or in the background.

:::

## Pinning a version with `toolchain`

A project can require an exact compiler version with `toolchain: "X.Y.Z"` in the root `workspace.blood`, or in a standalone `package.blood` when the package has no workspace. The version has no `v` prefix. If the pinned compiler is too old for the project's syntax or manifests, the error names the oldest allowed version.

```blood title="workspace.blood"
Workspace {
    members: ["app", "shared"]
    toolchain: "0.0.27"
}
```

When you run `blood` inside the project, it searches upward for a manifest, reads `toolchain:`, and switches to that version before loading the workspace. If the version is not installed, Blood prompts before downloading it. Four commands manage installed compilers and pins:

```bash title="Terminal"
blood toolchain install 0.0.27
blood toolchain list
blood toolchain default 0.0.27
blood toolchain use 0.0.27
```

| Command | Effect |
|---|---|
| `install <X.Y.Z>` | Downloads that version into `~/.blood/toolchains/`. Works on macOS arm64, Linux x86-64, and Linux arm64 when the release has an archive. |
| `list` | Lists installed versions; `*` marks the version currently running. |
| `default <X.Y.Z>` | Points `~/.blood/bin/blood` at an installed version. |
| `use <X.Y.Z>` | Writes the `toolchain:` pin into the project manifest. |

Windows lacks `install`, automatic download, and `default`. Install each version into its own folder with `install.ps1 -Version X.Y.Z -InstallRoot "$env:LOCALAPPDATA\Blood\toolchains\vX.Y.Z" -NoPathUpdate`. In GitHub Actions, `anomalyco/blood/.github/actions/setup-blood@v<version>` reads the pin and caches the compiler and fetched packages.

Environment variables and flags control which toolchain runs and whether Blood may download one:

| Setting | Effect |
|---|---|
| `BLOOD_TOOLCHAIN=X.Y.Z` | Overrides the manifest pin for this invocation. |
| `BLOOD_TOOLCHAIN=local` | Ignores the manifest pin and uses the running compiler. |
| `BLOOD_TOOLCHAIN_AUTO=1` | Skips the download prompt, even with no terminal. |
| `BLOOD_TOOLCHAIN_AUTO=0` | Refuses automatic downloads. |
| `BLOOD_OFFLINE=1` | Offline mode; toolchain auto-downloads and `blood update` refuse. |

Without `BLOOD_TOOLCHAIN_AUTO=1`, a missing pinned version fails when there is no terminal, in CI, or under an agent harness. `BLOOD_TOOLCHAIN_AUTO=0`, `BLOOD_OFFLINE=1`, `--offline`, and `--frozen` always refuse an automatic download. `--frozen` also refuses network access in package commands.

Blood's own packages lock to `refs/tags/vX.Y.Z`, so run `blood pkg update` after changing `X.Y.Z` in a project that depends on them.

Two more variables change where packages and compilers come from, which is useful for mirrors, forks, and prerelease testing:

| Variable | Effect |
|---|---|
| `BLOOD_TOOLCHAIN_REPO=owner/repo` | GitHub repository for compilers and Blood's own packages (default `anomalyco/blood`). If unset, compiler downloads try `BLOOD_RELEASE_REPO`. |
| `BLOOD_PKG_OFFICIAL_REPO` | Overrides the official repository URL while keeping the `.Blood` release tag. Use an `https://` URL or a clone's full path. |
| `BLOOD_PKG_CACHE` | Package cache outside the checkout; default `~/.cache/blood/v1/pkgs` (`%LOCALAPPDATA%\blood\cache\v1\pkgs` on Windows). |
| `BLOOD_PKG_ALLOW_LOCAL=1` | For testing, lets fetched packages depend on local `file://` repositories. Your own `deps` never need it. |
| `BLOOD_STD_STORE` | Precompiled `std` store; default `std-store` beside the `blood` binary. `0`, `off`, `none`, or a blank value disables it until unset or set to a path. A path is ignored on a version switch, while an off value stays set. |

Keep these variables set for `blood check`, `blood test`, and `blood build`, not only for one command. For private GitHub repositories, run `gh auth login` and `gh auth setup-git`.

## Read the release notes and API diff

Every release archive ships its migrations and a copy of the agent skill. On macOS and Linux the installed layout places them under the toolchain directory; on Windows they live under the shared `share/blood/` folder:

| Platform | Toolchain root | Migrations | Skill |
|---|---|---|---|
| POSIX | `~/.blood/toolchains/v<X.Y.Z>/` | `share/migrations/` | `share/skill/` |
| Windows | `%LOCALAPPDATA%\Programs\Blood\` | `share/blood/migrations/` | `share/blood/skill/` |

The migrations folder holds `UPGRADE.md`, `api-diff.txt`, and any `to-*.blood` migration files. Read `UPGRADE.md` first, then scan `api-diff.txt` for public signatures that changed or disappeared. Refresh any local copy of the Blood skill from the new `share/skill/` folder so agent instructions match the installed compiler.

On POSIX, manual extracts that are group- or world-writable (mode `0775`) are refused. Fix the permissions with `chmod -R go-w <dir>`.

## Keep packages and `package.lock` in step

`blood pkg update` rewrites `package.lock` only; `blood pkg fetch` fetches and verifies what the lock names. A dependency with `source: .Blood` locks to `refs/tags/v<X.Y.Z>` and refuses an `@ref` suffix or `--tag`, `--branch`, and `--rev`.

Before running a source rewrite for a new compiler version, update the lockfile. Stale lock references fail the rewrite preview too. On projects pinned to older versions, prefix commands with `BLOOD_TOOLCHAIN=local` or the explicit version `X.Y.Z` so the pin does not select the old compiler.

```bash title="Terminal"
blood pkg update --dry-run
blood pkg update
blood pkg lock
blood pkg fetch
```

`blood pkg update` accepts a single `NAME`, `--dry-run`, and `--offline`; it has no `--frozen`. `blood pkg lock` regenerates `package.lock` from the manifests (accepts `--offline`) after you edit `Dep` or `Grant` entries by hand. `blood pkg fetch` keeps `package.lock` untouched, accepts `--offline`, and with `--frozen` checks the cache offline. `BLOOD_OFFLINE=1`, `--offline`, and `--frozen` also block native archive downloads from a package's `ffi` block.

## Preview and apply rewrites

`blood rewrite` migrates source in place on macOS and Linux; on Windows these live rewrite modes exit 2. It is preview-first: without `--apply`, it prints the planned changes and writes nothing.

```bash title="Terminal"
blood rewrite --list
blood rewrite --to 0.0.27 --from 0.0.26
blood rewrite --to 0.0.27 --from 0.0.26 --apply
blood rewrite --pass namespace-semicolon
blood rewrite RULES.blood --from 0.0.26
```


- `--list` prints the built-in passes and accepts `--json`; it rejects every other flag.
- `--to X.Y.Z [--from A.B.C] [--apply]` composes all bundled `to-*.blood` migrations in the half-open range `(from, to]`, stops at a release marked `bridge`, and bumps the root manifest's `toolchain:` pin unless you pass `--in DIR`.
- `--to` reads only the `toolchain:` pin. Pass `--from A.B.C` when the manifest is unpinned or was already bumped; migration files also accept `from_before`.
- For trusted pins below `0.0.26`, prefix the command with `BLOOD_TOOLCHAIN=local`.
- `--pass NAME [--apply] [--in DIR]...` previews one built-in pass; `RULES.blood [--from A.B.C] [--apply]` runs a declarative migration file. `--in DIR` is repeatable and takes a relative directory; `--json` works on these modes too.

`--apply` requires a clean Git tree, including `package.lock` and untracked files. Commit first, or pass `--allow-dirty`; a single untracked `RULES.blood` file is allowed. Syntax-only passes and `RULES.blood` runs commit per file; planned runs (`leading-dot`, `drop-batches`) and `--to` commit as one batch.

These built-in passes are idempotent:

| Pass | Rewrites |
|---|---|
| `namespace-semicolon` | Strips a trailing `;` after `namespace`. |
| `explicit-visibility` | Adds `pub` to bare top-level items (not `test` or `impl`) and bare struct fields. |
| `bare-match-variant` | Drops empty `{}` or `{ .. }` on `.V` in `match`, `is`, and `let ... else`. |
| `leading-dot` | Rewrites `E.V` to `.V` where type checking stays clean (batch). |
| `callable-type` | Turns pipe closure types into `A -> R` and drops extra one-parameter parentheses. |
| `attribute-syntax` | Changes `=`-keyed attribute arguments to `:` and drops empty `@attr()` parentheses. |
| `drop-batches` | Drops default-equivalent `batches:` in `package.blood`; refuses when not equivalent (batch). |

`flip-visibility` is disabled: it is reserved, not idempotent, not listed by `--list`, and exits 2 if named.

:::trap An empty preview can mean the pin is already at the target

`blood rewrite --to` reads only the `toolchain:` pin. If the manifest is unpinned or was already bumped to the target version, pass `--from A.B.C`; otherwise the `(from, to]` range is empty and nothing changes. Stale `package.lock` references fail the preview too, so run `blood pkg update` first.

:::

A migration file uses `schema_version: 1`, with optional `to`, `bridge`, `.Pass.from_before`, and `origin` (`.Std`, `.Blood`, `.Workspace`, or `.Git`):

```blood title="RULES.blood"
Migration { rules: [
  .Rename { from: "cache.Old", to: "cache.New", origin: .Blood }
  .Replace { pattern: r#"cache.old($x)"#, to: r#"cache.new($x)"# }
  .Note { symbol: "cache.gone", message: "use cache.New", origin: .Blood }
  .Pass { name: "namespace-semicolon" }
] }
```

Migrations run in a fixed order: manifest `.Pass` (`drop-batches`), `.Rename` and `.Note`, typed `.Replace` on exact live public paths before bumping the pin, `leading-dot`, then syntax passes. `.Rename` re-stages the affected file and exits 1 when blocked; it skips `x.method()` forms and notes unpaired local moves. `.Replace` is isolated and holds the pin when deferred, skipped, or unbound.

After rewriting, use the linter's autofix for the four machine-applicable fixes (`redundant_self_copy`, `needless_clone`, `dead_provide_arena`, `needless_get_cloned`):

```bash title="Terminal"
blood lint --fix --dry-run
blood lint --fix
blood test
blood check
blood lint
```

`blood lint --fix` writes directly without a clean-tree check, aborts if the overlay re-check fails, and requires `--dry-run` when `--frozen` is set. Finish with `blood test`, `blood check`, and `blood lint`; run `blood build` before shipping a binary.

:::exercise Upgrade a project pinned to 0.0.26

Your workspace has `toolchain: "0.0.26"` and `.Blood` dependencies. Write the command sequence to update the compiler, pin `0.0.27`, refresh the lockfile, preview and apply the migrations, run lint fixes, and verify the result.

:::answer Show the sequence

```bash title="Terminal"
blood update --check
blood update
blood toolchain use 0.0.27
blood pkg update --dry-run
blood pkg update
blood rewrite --to 0.0.27 --from 0.0.26
blood rewrite --to 0.0.27 --from 0.0.26 --apply
blood lint --fix --dry-run
blood lint --fix
blood test
blood check
blood lint
```

Read `UPGRADE.md` and `api-diff.txt` from the new toolchain before applying. Commit the tree (including `package.lock`) before `--apply`, or add `--allow-dirty` when you deliberately keep uncommitted work. `blood toolchain use 0.0.27` writes the pin, so pass `--from 0.0.26` to tell `--to` where the migration range starts. Finish with a `blood build` if you ship a binary.
:::

:::
## What comes next

You can now move a project across compiler releases without surprises: update the toolchain, pin it, read the migration notes, refresh the lockfile, and apply rewrites with a clean diff. Next, apply [style, naming, and project structure](style-naming-structure.html) so rewrites and reviews stay predictable, and keep [glossary and upgrade notes](glossary-upgrade-notes.html) nearby for pre-alpha caveats. When you want to build a full program, continue with the [command-line capstone](capstone-cli.html) or revisit [packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
