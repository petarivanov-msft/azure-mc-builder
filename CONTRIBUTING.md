# Contributing to Azure Machine Configuration Builder

Thanks for your interest in contributing! This is a personal open-source project, and contributions are welcome.

## Quick Start

```bash
git clone https://github.com/petarivanov-msft/azure-mc-builder.git
cd azure-mc-builder
npm install
npm run dev      # → http://localhost:5173
npm test         # Vitest unit tests
npm run lint     # ESLint
npm run build    # Production build
```

PowerShell 7.2+ (`pwsh`) is required for `npm test`. Runtime contract tests use isolated mocks and never contact
Azure or install modules. Native Windows/Ubuntu CI separately exercises real compilation and controlled packages.

## Architecture Overview

Official authoring has separate native tests. On a disposable Windows/Ubuntu worker:

```powershell
./scripts/restore.ps1 -CachePath ./modules.local
$env:MC_NATIVE_TESTS = '1'
$env:MC_NATIVE_RUNTIME = '1'
$env:MC_NATIVE_REMEDIATE = '1' # Only on a disposable host: modifies a dedicated marker
npx vitest run src/generators/__tests__/nativeCompiler.test.ts src/generators/__tests__/nativeRuntime.test.ts --no-file-parallelism
```

These tests compile every matching-OS catalog resource/template and use the same runtime shipped in the browser
download. Mock contracts run in the normal suite. See [official authoring](docs/OFFICIAL-AUTHORING.md).

### Run every template the way a user does

The project matrix exports all templates, resource types and variants with the real generator, then runs
`package.ps1`, `test.ps1` and offline policy generation on each one on the host you run it on. Use a disposable,
elevated host (Administrator on Windows, root on Linux): evaluation executes the package code.

```powershell
$env:MC_MATRIX_OUT = './matrix-out'
npx vitest run src/generators/__tests__/exportMatrix.test.ts

# Windows, elevated shell. Add -IncludeRemediation only on a disposable machine.
./e2e/matrix/run-matrix.ps1 -MatrixPath ./matrix-out -Kind template,variant
```

Linux needs systemd for services, sshd and kernel parameters, so run it in a container (Podman or Docker). Pick the
distribution with `-Base` (Ubuntu, Debian or `mcr.microsoft.com/powershell:azurelinux-3.0`); `-Behavior` additionally checks that the SSH, file-permission and user-security
templates report compliant on a stock host and flip when it drifts:

```powershell
./e2e/linux/run.ps1 -MatrixPath ./matrix-out -Base mcr.microsoft.com/powershell:ubuntu-24.04 -Behavior
```

Rootless Podman cannot write host-global kernel parameters, so `-IncludeRemediation` for the sysctl template needs
rootful Podman or Docker (CI uses Docker). The Machine Configuration agent reads the host kernel's /proc/version, so the launcher presents a neutral one when a Debian container runs on an Ubuntu kernel (or the reverse); otherwise the agent refuses it as an old Ubuntu. The browser download path is covered by `e2e/smoke/run-site-smoke.ps1`
(needs `npm install --no-save playwright` and a browser).

The Azure Update Manager settings templates are also checked for compliant and drifted states, and corrected, on Windows with
`e2e/windows/behavior.ps1`. It edits the Windows Update policy keys, the Microsoft Update service registration and a stand-in `himds` service on the machine it
runs on (and puts them back), so run it only on a disposable, elevated host; CI uses a GitHub-hosted runner.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for a deep dive. The short version:

The editor exports a source-project ZIP. The shared PowerShell runtime compiles, packages, tests and publishes it.
Do not add a browser MOF compiler, handwritten policy templates, or a second packaging implementation.

### Key Directories

| Path | What |
|------|------|
| `src/components/` | React UI — `AppLayout.tsx` is the main shell |
| `src/generators/` | DSC source and source-project file/ZIP generation |
| `src/schemas/` | Windows (16) & Linux (8) DSC resource schemas |
| `src/templates/` | 9 pre-built configuration templates |
| `src/store/` | Zustand store with undo/redo, validation, localStorage persistence |
| `src/types/` | TypeScript types (`ConfigurationState`, `ResourceInstance`, etc.) |
| `scripts/` | Shared official compiler/package/test/publish runtime and toolchain lock |
| `e2e/` | Executable PowerShell runtime contract tests |
| `docs/` | Architecture, templates, permissions, FAQ |

### How Generators Work

1. **ps1Generator** emits DSC source with safe literals and pinned imports.
2. **officialProjectGenerator** validates the project, includes the shared scripts and creates its README.
3. **bundleGenerator** exposes the single source-project ZIP export.
4. **scripts/McBuilder.psm1** delegates final artifact generation to Microsoft's tools after download.

### Generator Testing

Tests cover all schemas in both modes, template round-trips, safe source formatting, validation, persistence and
runtime contracts. Native compiler/runtime tests in the same test directory are enabled explicitly on disposable
Windows/Ubuntu CI runners. They validate actual Set reports as well as subsequent Get results and reject partial failures.

## Adding a New Resource Schema

1. Create `src/schemas/windows/myResource.ts` or `src/schemas/linux/myResource.ts`
2. Follow the `ResourceSchema` interface:
   ```typescript
   export const myResource: ResourceSchema = {
     resourceName: 'MyResource',       // DSC resource name
     description: 'What it checks',
     platform: 'Windows',              // or 'Linux'
     moduleName: 'PSDscResources',     // DSC module that contains it
     moduleVersion: '2.12.0.0',
     mofClassName: 'MSFT_MyResource',  // MOF class (or just 'myResource' for Linux nx*)
     dscV3TypeName: 'MyModule/MyResource',
     category: 'System',
     properties: [
       { name: 'Name', type: 'string', required: true, isKey: true, description: '...' },
       // ...
     ],
   };
   ```
3. Export from `src/schemas/index.ts`
4. Update the verified native class allowlist and `scripts/toolchain.lock.json` when adding a module/version.
5. Run regular and native tests. Do not infer execution support from successful source generation alone.

## Adding a New Template

1. Create `src/templates/myTemplate.ts`
2. Export a `TemplateInfo` object:
   ```typescript
   export const myTemplate: TemplateInfo = {
     name: 'My Template',
     description: 'What this template configures',
     platform: 'Windows',
     resourceCount: 3,
     config: { /* full ConfigurationState */ },
   };
   ```
3. Add to the `templates` array in `src/templates/index.ts`
4. Add to `docs/TEMPLATES.md`

## Pull Request Checklist

- [ ] All tests pass: `npm test`
- [ ] Lint passes: `npm run lint`
- [ ] Build succeeds: `npm run build`
- [ ] New schemas have test coverage (automatic via `allResources.test.ts`)
- [ ] New templates are documented in `docs/TEMPLATES.md`
- [ ] PR description explains what changed and why

CI runs lint, unit tests and build, then the full project matrix on Windows and on Ubuntu 22.04, Ubuntu 24.04,
Debian 12 and Azure Linux 3 (with systemd), plus a browser download test of the built site. A summary comment is posted on your PR.
The **CI Result** check is green only when all of it passes; require it in branch protection. A merge to `main` is
deployed to GitHub Pages only after CI Result passes, then the live site is verified.

## Releasing

`package.json` is the canonical source for the builder application version. Do not confuse it with the version
in an exported configuration, which belongs to that user's package.

For each release:

1. Choose the next semantic version and run `npm version patch --no-git-tag-version` (use `minor` or `major` when appropriate) to update `package.json` and `package-lock.json`.
2. Move the relevant notes from `Unreleased` into a dated `x.y.z` section in [CHANGELOG.md](CHANGELOG.md).
3. Run `npm ci`, `npm run lint`, `npm test`, and `npm run build`; review the version and changelog diff.
4. Merge the reviewed release commit to `main`, then create and push an annotated `vX.Y.Z` tag from that commit with `git tag -a vX.Y.Z -m "Release vX.Y.Z"` and `git push origin vX.Y.Z`.
5. Publish a GitHub Release for that tag and include the corresponding changelog notes.

## Code Style

- TypeScript strict mode
- No `any` in production code (tests may use it for deeply nested JSON assertions)
- Prefer `const` over `let`
- Generator functions are pure — they take `ConfigurationState` and return strings/buffers

## Reporting Issues

- Use GitHub Issues for bugs and feature requests
- For bugs: include browser, OS, and steps to reproduce
- For schema requests: include the DSC resource name, module, and a sample MOF snippet if possible

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).

## Disclaimer

This is a personal project and is not affiliated with or endorsed by Microsoft.
