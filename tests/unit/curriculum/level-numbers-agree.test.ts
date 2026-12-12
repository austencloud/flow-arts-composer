import { describe, expect, it } from "vitest";
import { getLevelConstraints } from "../../../packages/domain/src/curriculum/level-constraints";
import {
  getPlacementsAtLevel,
  PLACEMENT_DEFINITIONS,
} from "../../../packages/domain/src/constants/placement-groups";
import type { MajorLevel } from "../../../packages/domain/src/types/curriculum";
import { registerEducationalTools as registerLocal } from "../../../mcp-server/src/tools/educational-tools";
import { registerEducationalTools as registerPackaged } from "../../../mcp-server-pkg/src/tools/educational-tools";

// The ladder in level-constraints.ts is the owner. Everything below once
// carried an older numbering (centre 4, interradials 6).
const LEVELS: MajorLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

type Handler = (
  input: Record<string, unknown>
) => Promise<{ content: { text: string }[] }>;

function toolsOf(register: typeof registerLocal): Map<string, Handler> {
  const tools = new Map<string, Handler>();
  register({
    tool: (name: string, ...args: unknown[]) =>
      tools.set(name, args.at(-1) as Handler),
  } as never);
  return tools;
}

async function ask(
  tools: Map<string, Handler>,
  tool: string,
  input: Record<string, unknown>
): Promise<string> {
  const answer = await tools.get(tool)!(input);
  return answer.content.map((part) => part.text).join("\n");
}

describe("level numbers agree with the ladder", () => {
  it("offers each placement from the level its own definition names", () => {
    for (const level of LEVELS) {
      const expected = Object.entries(PLACEMENT_DEFINITIONS)
        .filter(([, placement]) => placement.level <= level)
        .map(([name]) => name);
      expect(getPlacementsAtLevel(level).sort(), `Level ${level}`).toEqual(
        expected.sort()
      );
      // The words the ladder itself uses for the two later groups.
      const terms = getLevelConstraints(level);
      expect(/\bzeta\b/.test(terms)).toBe(expected.includes("zeta"));
      expect(/\bterra\b/.test(terms)).toBe(expected.includes("terra"));
    }
    for (const level of [1, 2, 3, 4]) {
      expect(getPlacementsAtLevel(level)).toEqual(["alpha", "beta", "gamma"]);
    }
  });

  it.each([
    ["mcp-server", registerLocal],
    ["mcp-server-pkg", registerPackaged as typeof registerLocal],
  ])("%s teaches the same numbers", async (_name, register) => {
    const tools = toolsOf(register);
    const short = await ask(tools, "get_alphabet_info", { compact: true });
    expect(short).toContain(
      "4=quarter turns+interradials, 5=skewed grid, 6=center point"
    );
    const full = await ask(tools, "get_alphabet_info", { compact: false });
    for (const line of `${short}\n${full}`.split("\n")) {
      if (/^- (Levels|Orientations):/.test(line)) continue;
      if (/cent(er|ric) point|at center|hash/i.test(line)) {
        expect(line).not.toMatch(/\bL(evel )?4\b/);
      }
      if (/interradial/i.test(line)) expect(line).not.toMatch(/Level 6/);
    }
    for (const [name, level] of [
      ["alpha", 1],
      ["beta", 1],
      ["gamma", 1],
      ["zeta", 5],
      ["eta", 5],
      ["tau", 6],
      ["terra", 6],
    ] as const) {
      const text = await ask(tools, "get_placement_info", { placement: name });
      expect(text, name).toContain(`**Introduced:** Level ${level}`);
    }
  });
});
