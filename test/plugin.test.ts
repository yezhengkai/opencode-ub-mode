import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Plugin, Skill } from "@opencode/plugin";
import type { CommandDefinition } from "@opencode/plugin/promise/command";
import type { SessionContext } from "@opencode/plugin/promise/session";
import type { Info as ToolInfo } from "@opencode/plugin/promise/tool";

type SpawnMockCall = {
  command: string;
  args: string[];
  options: Record<string, unknown>;
};

class MockStream extends EventEmitter {
  setEncoding(_encoding: BufferEncoding): this {
    return this;
  }
}

class MockChildProcess extends EventEmitter {
  readonly stdout = new MockStream();
  readonly stderr = new MockStream();
  readonly kill = vi.fn(() => true);
}

const { spawnCalls, resetMock } = vi.hoisted(() => {
  const calls: SpawnMockCall[] = [];

  return {
    spawnCalls: calls,
    resetMock() {
      calls.length = 0;
    }
  };
});

vi.mock("node:child_process", async () => {
  const { EventEmitter: EE } = await import("node:events");
  class HoistedStream extends EE {
    setEncoding() {
      return this;
    }
  }
  class HoistedChild extends EE {
    stdout = new HoistedStream();
    stderr = new HoistedStream();
    kill = vi.fn(() => true);
  }

  return {
    spawn: vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
      spawnCalls.push({ command, args, options });
      const child = new HoistedChild();
      // Execute queued outcome asynchronously after listeners attach.
      queueMicrotask(() => {
        const event = pendingOutcome;
        event(child as unknown as MockChildProcess);
      });
      return child;
    })
  };
});

let pendingOutcome: (child: MockChildProcess) => void = () => {};

function setSpawnOutcome(fn: (child: MockChildProcess) => void) {
  pendingOutcome = fn;
}

import plugin from "../src/index";
import { UB_MODE_DESCRIPTION, UB_MODE_SKILL } from "../src/skill";

interface SetupHarness {
  skills: Skill.Info[];
  commands: CommandDefinition[];
  namespaces: Array<{ name: string; description?: string }>;
  tools: Map<string, ToolInfo>;
  promptCalls: unknown[];
  contextHook?: (event: SessionContext) => Promise<void> | void;
}

async function setupPlugin(options: Record<string, unknown> = {}, projectDir = resolve("/tmp/ub-mode-test-project")): Promise<SetupHarness> {
  const harness: SetupHarness = {
    skills: [],
    commands: [],
    namespaces: [],
    tools: new Map(),
    promptCalls: []
  };

  const ctx = {
    location: {
      project: { directory: projectDir }
    },
    options,
    skill: {
      transform: async (fn: (editor: { add: (skill: Skill.Info) => void }) => void) => {
        fn({ add: (s) => harness.skills.push(s) });
      }
    },
    command: {
      transform: async (fn: (editor: { add: (cmd: CommandDefinition) => void }) => void) => {
        fn({ add: (c) => harness.commands.push(c) });
      }
    },
    tool: {
      transform: async (fn: (editor: { namespace: (ns: { name: string; description?: string }) => void; add: (tool: ToolInfo) => void }) => void) => {
        fn({
          namespace: (ns) => harness.namespaces.push(ns),
          add: (t) => harness.tools.set(t.name, t)
        });
      }
    },
    session: {
      prompt: async (input: unknown) => {
        harness.promptCalls.push(input);
        return {} as never;
      },
      hook: async (name: string, handler: (event: SessionContext) => Promise<void> | void) => {
        if (name === "context") {
          harness.contextHook = handler;
        }
      }
    }
  };

  await plugin.setup(ctx as unknown as Plugin.Context);
  return harness;
}

const dummyToolCtx = {
  signal: new AbortController().signal,
  progress: async () => {}
} as unknown as Parameters<ToolInfo["execute"]>[1];

describe("opencode-ub-mode plugin", () => {
  beforeEach(() => {
    resetMock();
    setSpawnOutcome((child) => {
      child.stdout.emit("data", "ok\n");
      child.emit("close", 0, null);
    });
  });

  it("defines plugin id and registers skill, command, tools, and context hook", async () => {
    const projectDir = resolve("/tmp/demo-repo");
    const harness = await setupPlugin({}, projectDir);

    expect(plugin.id).toBe("ub-mode");
    expect(harness.skills).toHaveLength(1);
    expect(harness.skills[0]).toMatchObject({
      id: "ub-mode",
      name: "ub-mode",
      description: UB_MODE_DESCRIPTION,
      content: UB_MODE_SKILL,
      autoinvoke: false
    });

    expect(harness.commands.map((c) => c.name)).toEqual(["ub-mode"]);
    expect(harness.namespaces).toEqual([
      {
        name: "ub",
        description: "ub-mode engineering workflow and deterministic quality gates"
      }
    ]);
    expect(Array.from(harness.tools.keys())).toEqual(["crap", "dry", "mutate", "uml"]);
    expect(harness.contextHook).toBeTypeOf("function");
  });

  it("submits skill instructions and guardrails when /ub-mode executes", async () => {
    const harness = await setupPlugin();
    const cmd = harness.commands[0];

    await cmd.execute({
      sessionID: "sess-1" as never,
      prompt: { text: "Refactor billing service", files: [] } as never,
      delivery: "steer" as never
    });

    expect(harness.promptCalls).toHaveLength(1);
    const call = harness.promptCalls[0] as { sessionID: string; text: string };
    expect(call.sessionID).toBe("sess-1");
    expect(call.text).toContain("# ub-mode");
    expect(call.text).toContain("Guardrails:");
    expect(call.text).toContain("Refactor billing service");
  });

  it("pushes ub-mode workflow instructions into session context hook", async () => {
    const harness = await setupPlugin();
    const system: Array<{ type: string; text: string }> = [];

    await harness.contextHook?.({ system } as unknown as SessionContext);

    expect(system).toHaveLength(1);
    expect(system[0].type).toBe("text");
    expect(system[0].text).toContain("First Make it Work, Then Make it Right, Follow Practice");
    expect(system[0].text).toContain("Guardrails:");
  });

  it("runs ub_crap with --changed by default and --threshold when specified", async () => {
    const harness = await setupPlugin({ crapperPath: "/custom/crapper" });
    const crap = harness.tools.get("crap");
    expect(crap).toBeDefined();

    const result = await crap!.execute({ threshold: 10 }, dummyToolCtx);
    expect(result).toEqual({ content: "ok" });
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0].command).toBe("/custom/crapper");
    expect(spawnCalls[0].args).toEqual(["--changed", "--threshold", "10"]);
    expect(spawnCalls[0].options.shell).toBe(false);
  });

  it("rejects paths that escape the project root", async () => {
    const projectDir = resolve("/tmp/ub-project");
    const harness = await setupPlugin({}, projectDir);
    const crap = harness.tools.get("crap")!;

    await expect(crap.execute({ paths: ["../secret.ts"] }, dummyToolCtx)).rejects.toThrow(
      "Path escapes project root"
    );
    expect(spawnCalls).toHaveLength(0);
  });

  it("runs ub_dry with resolved project paths and --edn", async () => {
    const projectDir = resolve("/tmp/ub-project");
    const harness = await setupPlugin({}, projectDir);
    const dry = harness.tools.get("dry")!;

    await dry.execute({ paths: ["src"], threshold: 0.82 }, dummyToolCtx);

    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0].command).toBe("dryer");
    expect(spawnCalls[0].args).toEqual([resolve(projectDir, "src"), "--threshold", "0.82", "--edn"]);
  });

  it("runs ub_mutate with options and surfaces non-zero exit failures", async () => {
    const projectDir = resolve("/tmp/ub-project");
    const harness = await setupPlugin({}, projectDir);
    const mutate = harness.tools.get("mutate")!;

    setSpawnOutcome((child) => {
      child.stdout.emit("data", "1 surviving mutant\n");
      child.stderr.emit("data", "mutation gate failed\n");
      child.emit("close", 2, null);
    });

    await expect(
      mutate.execute({ paths: ["src/index.ts"], testCommand: "pnpm test", maxWorkers: 2 }, dummyToolCtx)
    ).rejects.toThrow(/mutator exited with code 2.*1 surviving mutant.*STDERR:\nmutation gate failed/s);

    expect(spawnCalls[0].args).toEqual([
      resolve(projectDir, "src/index.ts"),
      "--test-command",
      "pnpm test",
      "--max-workers",
      "2"
    ]);
  });

  it("validates ub_uml launcher inside project root and supports --restart", async () => {
    const projectDir = resolve("/tmp/ub-project");
    const harness = await setupPlugin({}, projectDir);
    const uml = harness.tools.get("uml")!;

    await uml.execute({ restart: true }, dummyToolCtx);
    expect(spawnCalls[0].command).toBe(resolve(projectDir, "./uml"));
    expect(spawnCalls[0].args).toEqual(["--restart"]);

    const escapedHarness = await setupPlugin({ umlPath: "../outside-uml" }, projectDir);
    await expect(escapedHarness.tools.get("uml")!.execute({}, dummyToolCtx)).rejects.toThrow(
      "UML launcher must be inside the project root."
    );
  });
});
