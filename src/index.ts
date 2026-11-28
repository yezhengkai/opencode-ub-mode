import { Plugin, Skill } from "@opencode/plugin";
import { spawn } from "node:child_process";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { UB_MODE_DESCRIPTION, UB_MODE_SKILL } from "./skill";

type ToolInput = Record<string, unknown>;

const UB_MODE_GUARDRAILS =
  "Guardrails: do not claim quality gates passed unless the tools actually ran successfully; start ub_mutate with changed files/functions before expanding; treat ub_dry matches as review candidates rather than automatic edits; do not push, delete unused worktrees/files, or discard uncommitted work without explicit user approval.";

const objectInput = {
  type: "object",
  properties: {
    paths: {
      type: "array",
      items: { type: "string" },
      description: "Optional project-relative files/directories. Defaults to --changed where supported."
    },
    changed: { type: "boolean", description: "Analyze git additions and edits." },
    threshold: { type: "number", description: "Optional tool-specific threshold." },
    testCommand: { type: "string", description: "Optional test command passed as one argument to mutator." },
    maxWorkers: { type: "integer", minimum: 1, maximum: 16 }
  },
  additionalProperties: false
} as const;

function within(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function checkedPaths(root: string, input: ToolInput): string[] {
  const paths = Array.isArray(input.paths) ? input.paths : [];
  return paths.map((value) => {
    if (typeof value !== "string" || value.trim() === "") throw new Error("paths must contain non-empty strings");
    const full = resolve(root, value);
    if (!within(root, full)) throw new Error(`Path escapes project root: ${value}`);
    return full;
  });
}

function runBinary(binary: string, args: string[], cwd: string, timeoutMs = 15 * 60_000): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(binary, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: process.env.CI ?? "1" }
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Could not start '${binary}': ${error.message}. Install the companion tool and verify PATH.`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const output = [stdout.trim(), stderr.trim() ? `STDERR:\n${stderr.trim()}` : ""].filter(Boolean).join("\n\n");
      if (code === 0) resolvePromise(output || `${binary} completed with no output.`);
      else reject(new Error(`${binary} exited with code ${code ?? "unknown"}${signal ? ` (signal ${signal})` : ""}.\n${output}`));
    });
  });
}

function argsFor(input: ToolInput, paths: string[], supportsChanged = true): string[] {
  const args: string[] = [];
  // Safe default: analyze the current diff rather than the entire repository.
  if (supportsChanged && (input.changed === true || (paths.length === 0 && input.changed !== false))) {
    args.push("--changed");
  } else {
    args.push(...paths);
  }
  return args;
}

export default Plugin.define({
  id: "ub-mode",
  async setup(ctx) {
    const projectRoot = resolve(ctx.location.project.directory);
    const options = (ctx.options ?? {}) as Record<string, unknown>;
    const binaries = {
      crapper: typeof options.crapperPath === "string" ? options.crapperPath : "crapper",
      dryer: typeof options.dryerPath === "string" ? options.dryerPath : "dryer",
      mutator: typeof options.mutatorPath === "string" ? options.mutatorPath : "mutator",
      uml: typeof options.umlPath === "string" ? options.umlPath : "./uml"
    };

    await ctx.skill.transform((editor) => {
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("ub-mode"),
          name: Skill.Name.make("ub-mode"),
          description: UB_MODE_DESCRIPTION,
          path: Skill.Info.fields.path.make(resolve(projectRoot, ".opencode/skills/ub-mode/SKILL.md")),
          content: UB_MODE_SKILL,
          autoinvoke: false
        })
      );
    });

    await ctx.command.transform((editor) => {
      editor.add({
        name: "ub-mode",
        description: "Apply the ub-mode engineering workflow to the current task.",
        execute: async ({ sessionID, prompt, delivery }) => {
          await ctx.session.prompt({
            sessionID,
            text: `${UB_MODE_SKILL}\n\n${UB_MODE_GUARDRAILS}\n\nApply this workflow to the task below. Keep an action log and report the verification results.\n\n${prompt.text}`,
            files: prompt.files,
            delivery
          });
        }
      });
    });

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "ub",
        description: "ub-mode engineering workflow and deterministic quality gates"
      });

      editor.add({
        name: "crap",
        description: "Run Uncle Bob crapper to calculate cyclomatic complexity, coverage and CRAP scores. Defaults to changed files; pass paths for a focused analysis.",
        input: objectInput,
        options: { namespace: "ub", codemode: false },
        execute: async (raw) => {
          const input = raw as ToolInput;
          const paths = checkedPaths(projectRoot, input);
          const args = argsFor(input, paths);
          if (typeof input.threshold === "number") args.push("--threshold", String(input.threshold));
          return { content: await runBinary(binaries.crapper, args, projectRoot) };
        }
      });

      editor.add({
        name: "dry",
        description: "Run Uncle Bob dryer to find structurally similar code. Similarity candidates are for review, not automatic deletion.",
        input: objectInput,
        options: { namespace: "ub", codemode: false },
        execute: async (raw) => {
          const input = raw as ToolInput;
          const paths = checkedPaths(projectRoot, input);
          const args = argsFor(input, paths);
          if (typeof input.threshold === "number") args.push("--threshold", String(input.threshold));
          args.push("--edn");
          return { content: await runBinary(binaries.dryer, args, projectRoot) };
        }
      });

      editor.add({
        name: "mutate",
        description: "Run Uncle Bob mutator. Prefer a changed file/path first because a full mutation run may be expensive. Mutator exit codes 2 and 3 are reported as failures.",
        input: objectInput,
        options: { namespace: "ub", codemode: false },
        execute: async (raw) => {
          const input = raw as ToolInput;
          const paths = checkedPaths(projectRoot, input);
          const args = argsFor(input, paths);
          if (typeof input.testCommand === "string" && input.testCommand.trim()) args.push("--test-command", input.testCommand);
          if (typeof input.maxWorkers === "number") args.push("--max-workers", String(input.maxWorkers));
          return { content: await runBinary(binaries.mutator, args, projectRoot, 60 * 60_000) };
        }
      });

      editor.add({
        name: "uml",
        description: "Start the project's Uncle Bob UML viewer using its local ./uml launcher. This starts a background companion process.",
        input: {
          type: "object",
          properties: { restart: { type: "boolean", description: "Restart the viewer." } },
          additionalProperties: false
        },
        options: { namespace: "ub", codemode: false },
        execute: async (raw) => {
          const input = raw as ToolInput;
          const launcher = resolve(projectRoot, binaries.uml);
          if (!within(projectRoot, launcher)) throw new Error("UML launcher must be inside the project root.");
          const args = input.restart === true ? ["--restart"] : [];
          return { content: await runBinary(launcher, args, projectRoot, 60_000) };
        }
      });
    });

    await ctx.session.hook("context", (event) => {
      event.system.push({
        type: "text",
        text: `When changing code, follow ub-mode: First Make it Work, Then Make it Right, Follow Practice. Use ub_crap, ub_dry and ub_mutate as appropriate. ${UB_MODE_GUARDRAILS} Keep an action log and report tests, metrics, limitations, and uncommitted changes.`
      });
    });
  }
});
