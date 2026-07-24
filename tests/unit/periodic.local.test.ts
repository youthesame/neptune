// @ts-expect-error Node typings are intentionally not part of the browser app.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
declare const process: { env: Record<string, string | undefined> };
import { norm, sub } from "../../src/core/math";
import {
  buildDisplayStructure,
  buildPreparedStructure,
} from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";

const localPath = process.env.NEPTUNE_C8_BTBT_CIF;
const run = localPath && existsSync(localPath) ? describe : describe.skip;

run("optional local molecular continuity acceptance", () => {
  it("reconstructs complete finite components without long display bonds", () => {
    const structure = readCif(readFileSync(localPath!, "utf8"));
    const prepared = buildPreparedStructure(structure);
    const display = buildDisplayStructure(structure, prepared, {
      scope: "unit-cell",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(structure.atoms).toHaveLength(36);
    expect(structure.symmetryOperations).toHaveLength(4);
    expect(display.atoms).toHaveLength(144);
    expect(prepared.components).toHaveLength(2);
    expect(
      prepared.components.every((component) => component.networkRank === 0),
    ).toBe(true);
    expect(
      prepared.components.map((component) => component.sites.length),
    ).toEqual([72, 72]);
    expect(display.bonds).toHaveLength(150);
    expect(
      prepared.bonds.some((bond) =>
        bond.shiftAToB.some((value) => value !== 0),
      ),
    ).toBe(true);
    expect(
      display.bonds.every(
        (bond) =>
          bond.cellOffsetA?.every((value) => value === 0) &&
          bond.cellOffsetB?.every((value) => value === 0),
      ),
    ).toBe(true);
    const lengths = display.bonds.map((bond) =>
      norm(
        sub(
          display.atoms[bond.atomAInstanceId].cartesian,
          display.atoms[bond.atomBInstanceId].cartesian,
        ),
      ),
    );
    expect(Math.max(...lengths)).toBeLessThan(2);
    expect(Math.max(...lengths)).toBeCloseTo(1.75489, 4);
  });
});
