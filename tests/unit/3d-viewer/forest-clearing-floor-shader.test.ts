import { describe, expect, it } from "vitest";
import {
  Mesh,
  type MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { createForestClearingFloor } from "#lib/shared/3d/environments/worlds/forest/forest-clearing-floor.js";

/**
 * A local declared twice in one GLSL block is a compile error. The browser
 * then skips the whole material without a visible failure: the floor is
 * simply not drawn and the terrain under it shows instead. A picture of the
 * scene does not give that away, so the patched shader text is checked here.
 */
function namesDeclaredTwiceInOneBlock(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const declaration =
    /^(?:float|int|bool|vec[234]|mat[234])\s+([A-Za-z_]\w*)\s*[=;]/;
  const scopes: Set<string>[] = [new Set()];
  const repeated: string[] = [];
  let parens = 0;
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    if (char === "{") scopes.push(new Set());
    else if (char === "}") scopes.pop();
    else if (char === "(") parens++;
    else if (char === ")") parens--;
    if (parens > 0 || (i > 0 && /\w/.test(code[i - 1] ?? ""))) continue;
    const match = declaration.exec(code.slice(i, i + 80));
    const name = match?.[1];
    if (!name) continue;
    const scope = scopes[scopes.length - 1];
    if (!scope) continue;
    if (scope.has(name)) repeated.push(name);
    scope.add(name);
  }
  return repeated;
}

describe("Forest clearing floor shader", () => {
  it("declares each local once, so the floor material compiles", () => {
    const floor = createForestClearingFloor({ groundY: 0, rimRadius: 3 });
    const materials: MeshStandardMaterial[] = [];
    floor.object.traverse((child) => {
      if (child instanceof Mesh) {
        materials.push(child.material as MeshStandardMaterial);
      }
    });
    expect(materials).toHaveLength(2);

    for (const material of materials) {
      const shader = {
        uniforms: {},
        vertexShader: "#include <common>\n#include <begin_vertex>",
        fragmentShader:
          "#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>",
      } as WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as never);

      expect(shader.fragmentShader).toContain("forestHeight");
      expect(namesDeclaredTwiceInOneBlock(shader.fragmentShader)).toEqual([]);
    }
    floor.dispose();
  });
});
