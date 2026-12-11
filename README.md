# OpenCode ub-mode plugin (V2)

An OpenCode **V2** plugin that brings the `unclebob/ub-mode` engineering workflow into OpenCode and exposes the companion quality tools.

## What it integrates

| Feature | OpenCode integration | External dependency |
|---|---|---|
| ub-mode principles | Registered skill `ub-mode` | None |
| `/ub-mode` | Native V2 command | None |
| CRAP score | `ub_crap` tool | `unclebob/crapper` |
| Duplication detection | `ub_dry` tool | `unclebob/dryer` |
| Mutation testing | `ub_mutate` tool | `unclebob/mutator` and sibling `crapper` checkout as required upstream |
| UML architecture viewer | `ub_uml` tool | `unclebob/uml-viewer` launcher (`./uml`) |

The skill is based on the upstream `SKILL.md`; the wrapper does not reimplement the analyzers.

## Requirements

### Runtime (using the plugin)

- OpenCode V2 with the V2 plugin API (`@opencode/plugin`) and its built-in plugin loader.
- The companion tools installed and available on `PATH`, or explicit executable paths in plugin options.
- `crapper`, `dryer`, and `mutator` currently cover Clojure, Java, Go, TypeScript/JavaScript, Rust, and Python according to their upstream support.

### Development (building and testing)

- Node.js (`>=22`) and `pnpm` (`12.x`).
- Source code uses standard TypeScript and `node:*` built-ins only (no `Bun.*` runtime globals) so it stays compatible with both Node.js/Vitest during development and OpenCode's runtime loader.

## Install locally

Copy this directory to your project, for example:

```text
your-project/
  .opencode/
    plugins/
      ub-mode/
        package.json
        src/index.ts
        src/skill.ts
```

Add to `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "./.opencode/plugins/ub-mode",
      "options": {
        "crapperPath": "crapper",
        "dryerPath": "dryer",
        "mutatorPath": "mutator",
        "umlPath": "./uml"
      }
    }
  ]
}
```

Restart OpenCode. Invoke `/ub-mode`; tools appear as `ub_crap`, `ub_dry`, `ub_mutate`, and `ub_uml`.

> **Local development note:** When testing a checkout managed with `pnpm` inside `.opencode/plugins/ub-mode`, copy the package files (`package.json`, `src/`) or verify that your OpenCode runtime resolves symlinked directories and `pnpm`'s `node_modules` layout if you mount it via a symbolic link.

For global use, place the package in a stable directory and reference its absolute path in the global OpenCode config.

## Example tool calls

- `ub_crap` with `{ "changed": true }`
- `ub_crap` with `{ "paths": ["src"] , "threshold": 10 }`
- `ub_dry` with `{ "paths": ["src"], "threshold": 0.82 }`
- `ub_mutate` with `{ "paths": ["src/domain/order.ts"], "maxWorkers": 2 }`
- `ub_uml` with `{}`

## Safety and behavior

- The wrappers use `spawn()` with `shell: false`; arguments are passed as an array, not interpolated into a shell command.
- Supplied analysis paths are resolved and rejected if they escape the OpenCode project root.
- The UML launcher must be inside the project root.
- Mutation testing can execute the project's test command. Treat it as code execution and only run it in a trusted checkout.
- `ub_uml` starts a background viewer. Use it only when the project has the upstream launcher installed.
- The plugin does not delete files, refactor code, commit, or push automatically.
- Tool output and non-zero exit codes are surfaced to the agent. A missing executable is not counted as a successful quality gate.

## Upstream companion setup

Follow the installation instructions in each upstream repository; do not assume installing this plugin installs the analyzers:

- https://github.com/unclebob/ub-mode
- https://github.com/unclebob/crapper
- https://github.com/unclebob/dryer
- https://github.com/unclebob/mutator
- https://github.com/unclebob/uml-viewer

`mutator` documents a sibling `crapper` checkout requirement. `uml-viewer` documents its own launcher/bootstrap flow and needs Clojure CLI and Java 21+.

## Development checks

```bash
pnpm install
pnpm typecheck
pnpm test
```

Then load it in a disposable OpenCode V2 project and verify:
1. `/ub-mode` registers and submits the skill instructions.
2. The four tools are visible.
3. `ub_crap` and `ub_dry` work on a tiny fixture.
4. `ub_mutate` reports baseline failures and surviving mutants as errors.
5. `ub_uml` starts only when `./uml` exists.

## Important implementation notes

- This package targets the **V2** plugin contract: `Plugin.define`, `ctx.skill.transform`, `ctx.command.transform`, `ctx.tool.transform`, and `ctx.session.hook`.
- It is not a V1 plugin and intentionally does not export a V1 `server()` implementation.
- Upstream skill text in `src/skill.ts` matches `SKILL.md` from `unclebob/ub-mode`; consult the canonical source for changes and attribution.
- Before publishing, pin `@opencode/plugin` to the exact compatible V2 SDK version used in your OpenCode installation rather than relying on `latest`.
