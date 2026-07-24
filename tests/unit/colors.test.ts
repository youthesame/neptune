import { describe, expect, it } from "vitest";
import {
  assignSelectedAtomColor,
  assignSelectedComponentColor,
  effectiveAtomColor,
} from "../../src/core/colors";
import { buildDisplayStructure, defaultPacking } from "../../src/core/pipeline";
import { readXyz } from "../../src/formats/xyz";

describe("selection color primitives", () => {
  it("applies atom over component over element precedence", () => {
    const structure = readXyz("2\ncolors\nC 0 0 0\nO 1.2 0 0\n");
    const display = buildDisplayStructure(structure, defaultPacking(structure));
    const atom = display.atoms[0];
    const components = assignSelectedComponentColor(
      {},
      display.atoms,
      [atom.stableId],
      "#00ff00",
    );
    expect(effectiveAtomColor(atom, {}, components)).toBe("#00ff00");
    const atoms = assignSelectedAtomColor({}, [atom.stableId], "#ff00ff");
    expect(effectiveAtomColor(atom, atoms, components)).toBe("#ff00ff");
    expect(effectiveAtomColor(display.atoms[1], atoms, components)).not.toBe(
      "#ff00ff",
    );
  });
});
