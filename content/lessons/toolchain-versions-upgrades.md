Blood is pre-alpha with no backward-compatibility guarantee before 1.0, so compiler versions are part of the build contract. Updates, pins, lockfiles, and rewrites are always explicit.

## Updating the compiler

```bash title="Terminal"
blood --version
blood update --check     # exit 0 current/paused, 1 available, 2 error/offline
blood update             # installs latest into ~/.blood/toolchains/, prints UPGRADE.md
```

- Updates never touch your project's `toolchain:` pin. `--json` is supported.
- Windows: `blood update` prints `install.ps1` steps instead of installing.

:::note No telemetry or background checks
Blood only contacts a release server when you run `blood update`, a toolchain download, or `blood pkg` without `--offline`.
:::

## Pinning a version with `toolchain`

```blood title="workspace.blood"
Workspace {
    members: ["app", "shared"]
    toolchain: "0.0.27"    // no 'v' prefix; also valid in standalone package.blood
}
```

```bash title="Terminal"
blood toolchain install 0.0.27   # download into ~/.blood/toolchains/
blood toolchain list             # * marks running version
blood toolchain default 0.0.27   # point ~/.blood/bin/blood at version
blood toolchain use 0.0.27       # write toolchain: pin into manifest
```

- Windows lacks `install`, auto-download, and `default`. Install side-by-side with `install.ps1 -Version X.Y.Z -InstallRoot "$env:LOCALAPPDATA\Blood\toolchains\vX.Y.Z" -NoPathUpdate`.
- GitHub Actions: `anomalyco/blood/.github/actions/setup-blood@v<version>`.
- After changing `X.Y.Z`, run `blood pkg update` so `.Blood` deps lock to `refs/tags/vX.Y.Z`.

### Environment variables

| Setting | Effect |
|---|---|
| `BLOOD_TOOLCHAIN=X.Y.Z` | Override manifest pin for this call |
| `BLOOD_TOOLCHAIN=local` | Ignore manifest pin; use running compiler |
| `BLOOD_TOOLCHAIN_AUTO=1` / `0` | Skip download prompt / refuse auto-downloads |
| `BLOOD_OFFLINE=1` | Refuse auto-downloads, updates, and network pkg/ffi access |
| `BLOOD_TOOLCHAIN_REPO=owner/repo` | Repo for compilers and official pkgs (fallback: `BLOOD_RELEASE_REPO`) |
| `BLOOD_PKG_OFFICIAL_REPO` | Override official pkg URL (`https://` or path), keeping `.Blood` tag |
| `BLOOD_PKG_CACHE` | Override pkg cache (default `~/.cache/blood/v1/pkgs`) |
| `BLOOD_PKG_ALLOW_LOCAL=1` | Allow fetched pkgs to depend on `file://` repos (testing) |
| `BLOOD_STD_STORE` | Precompiled `std` store (`0`/`off`/`none`/blank disables) |

For private GitHub repos, run `gh auth login && gh auth setup-git`.

## Release notes and API diff

| Platform | Toolchain root | Migrations | Skill |
|---|---|---|---|
| POSIX | `~/.blood/toolchains/v<X.Y.Z>/` | `share/migrations/` | `share/skill/` |
| Windows | `%LOCALAPPDATA%\Programs\Blood\` | `share/blood/migrations/` | `share/blood/skill/` |

- Read `UPGRADE.md` first, then `api-diff.txt` for changed/removed signatures.
- Refresh any local agent skill copy from `share/skill/`.
- POSIX manual extracts with mode `0775` are refused; fix with `chmod -R go-w <dir>`.

## Keep `package.lock` in step

```bash title="Terminal"
blood pkg update --dry-run   # preview lockfile updates (no --frozen flag)
blood pkg update             # rewrite package.lock (optional NAME, --offline)
blood pkg lock               # regenerate package.lock from manifests (--offline)
blood pkg fetch              # download & verify lockfile (--offline, --frozen)
```

- `.Blood` deps lock to `refs/tags/v<X.Y.Z>` and reject `@ref`, `--tag`, `--branch`, `--rev`.
- Update the lockfile before running `blood rewrite`; stale locks fail the preview.
- On older pinned repos, prefix with `BLOOD_TOOLCHAIN=local`.

## Preview and apply rewrites

```bash title="Terminal"
blood rewrite --list                         # list built-in passes (--json; no other flags)
blood rewrite --to 0.0.27 --from 0.0.26      # preview migrations in (from, to]
blood rewrite --to 0.0.27 --from 0.0.26 --apply
blood rewrite --pass namespace-semicolon     # preview one pass (--in DIR repeatable)
blood rewrite RULES.blood --from 0.0.26      # declarative migration file
```

- Live rewrites run on macOS and Linux (Windows exits `2`).
- `--apply` requires a clean Git tree including `package.lock` and untracked files (or `--allow-dirty`; one untracked `RULES.blood` is allowed).
- `--to` stops at any `bridge` release and bumps `toolchain:` unless `--in DIR` is passed. For trusted pins below `0.0.26`, use `BLOOD_TOOLCHAIN=local`.

:::trap Empty rewrite preview?
`blood rewrite --to` reads only the `toolchain:` pin. If unpinned or already bumped, pass `--from A.B.C` or `(from, to]` will be empty.
:::

### Built-in idempotent passes

| Pass | Rewrites |
|---|---|
| `namespace-semicolon` | Strip trailing `;` after `namespace` |
| `explicit-visibility` | Add `pub` to bare top-level items (not `test`/`impl`) and struct fields |
| `bare-match-variant` | Drop empty `{}` / `{ .. }` on `.V` in `match`, `is`, `let ... else` |
| `leading-dot` | Rewrite `E.V` to `.V` where typechecking stays clean (batch) |
| `callable-type` | Pipe closure types to `A -> R`; drop extra single-param parens |
| `attribute-syntax` | `=`-keyed attr args to `:`; drop empty `@attr()` parens |
| `drop-batches` | Drop default-equivalent `batches:` in `package.blood` (batch) |

`flip-visibility` is disabled and exits `2` if named.

### Declarative migration file

```blood title="RULES.blood"
Migration { rules: [
  .Rename { from: "cache.Old", to: "cache.New", origin: .Blood }
  .Replace { pattern: r#"cache.old($x)"#, to: r#"cache.new($x)"# }
  .Note { symbol: "cache.gone", message: "use cache.New", origin: .Blood }
  .Pass { name: "namespace-semicolon" }
] }
```

- Optional fields: `schema_version: 1`, `to`, `bridge`, `.Pass.from_before`, `origin` (`.Std`, `.Blood`, `.Workspace`, `.Git`).
- Execution order: `drop-batches`, `.Rename`/`.Note`, typed `.Replace` (holds pin if deferred/skipped/unbound), `leading-dot`, syntax passes.
- Finish with lint autofixes (`redundant_self_copy`, `needless_clone`, `dead_provide_arena`, `needless_get_cloned`):

```bash title="Terminal"
blood lint --fix --dry-run && blood lint --fix
blood test && blood check && blood lint
```

`blood lint --fix` edits directly (no clean-tree check), aborts if re-check fails, and requires `--dry-run` with `--frozen`.

:::exercise Upgrade a project pinned to 0.0.26
Update the compiler, pin `0.0.27`, refresh `package.lock`, preview and apply migrations, run lint fixes, and verify.

:::answer Show the sequence
```bash title="Terminal"
blood update --check && blood update
blood toolchain use 0.0.27
blood pkg update --dry-run && blood pkg update
blood rewrite --to 0.0.27 --from 0.0.26
blood rewrite --to 0.0.27 --from 0.0.26 --apply
blood lint --fix --dry-run && blood lint --fix
blood test && blood check && blood lint
```
Read `UPGRADE.md` and `api-diff.txt` before applying, and commit the tree (or pass `--allow-dirty`) before `--apply`.
:::
:::

## Next

Continue with [style, naming, and project structure](style-naming-structure.html), [glossary and upgrade notes](glossary-upgrade-notes.html), or [packages, dependencies, and workspaces](packages-dependencies-workspaces.html).
