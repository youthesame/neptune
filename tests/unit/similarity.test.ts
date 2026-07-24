import { describe, expect, it } from "vitest";
import { buildPreparedStructure } from "../../src/core/pipeline";
import { compareLocalPacking } from "../../src/core/similarity";
import { readCif } from "../../src/formats/cif";

const cif = (a: number, origin = 0) => `data_similarity
_cell_length_a ${a}
_cell_length_b 8
_cell_length_c 9
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C ${0.1 + origin} .2 .3
C2 C ${0.2 + origin} .2 .3
`;
const prepared = (text: string) => {
  const structure = readCif(text);
  return { structure, prepared: buildPreparedStructure(structure) };
};

describe("Neptune local packing fingerprint score", () => {
  it("is deterministic and exactly 100 for self", () => {
    const value = prepared(cif(7));
    const first = compareLocalPacking(value, value);
    const second = compareLocalPacking(value, value);
    expect(first).toEqual(second);
    expect(first.score).toBeCloseTo(100, 12);
    expect(first.heuristic).toBe(true);
    expect(first.nonProprietary).toBe(true);
  });

  it("is invariant to an origin translation and responds to cell changes", () => {
    const reference = prepared(cif(7));
    const translated = prepared(cif(7, 0.25));
    const changed = prepared(cif(8));
    expect(compareLocalPacking(reference, translated).score).toBeCloseTo(
      100,
      10,
    );
    expect(compareLocalPacking(reference, changed).score).toBeLessThan(100);
  });

  it("enumerates exact nearest images across an equivalent skew basis", () => {
    const orthogonal = prepared(`data_basis
_cell_length_a 10
_cell_length_b 2
_cell_length_c 9
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 .2 .3
C2 C .2 .2 .3
`);
    const skew = prepared(`data_basis
_cell_length_a 10
_cell_length_b 100.0199980004
_cell_length_c 9
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 1.145762838
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C -1.9 .2 .3
C2 C -1.8 .2 .3
`);
    expect(compareLocalPacking(orthogonal, skew).score).toBeCloseTo(100, 6);
  });

  it("documents and preserves uniform-scale invariance", () => {
    const reference = prepared(cif(7));
    const scaled = prepared(`data_scaled
_cell_length_a 14
_cell_length_b 16
_cell_length_c 18
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 .2 .3
C2 C .2 .2 .3
`);
    expect(compareLocalPacking(reference, scaled).score).toBeCloseTo(100, 10);
  });

  it("handles coincident disconnected centroids without NaN or hanging", () => {
    const coincident = prepared(`data_coincident
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .2 .2 .2
C2 C .2 .2 .2
`);
    const result = compareLocalPacking(coincident, coincident);
    expect(result.score).toBeCloseTo(100);
    expect(Number.isFinite(result.crystalDistance)).toBe(true);
  });
});
