import { describe, expect, it } from "vitest";
import { buildPreparedStructure } from "../../src/core/pipeline";
import {
  MAX_DISTINCT_PACKING_ENVIRONMENTS,
  compareLocalPacking,
} from "../../src/core/similarity";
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
const monatomicLine = (count: number) => {
  const positions: number[] = [];
  let x = 5;
  for (let index = 0; index < count; index++) {
    positions.push(x);
    x += 3 + index * index * 0.001;
  }
  const a = x + 20;
  return prepared(`data_distinct_environments
_cell_length_a ${a}
_cell_length_b 1200
_cell_length_c 1300
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
${positions
  .map((position, index) => `He${index + 1} He ${position / a} .1 .1`)
  .join("\n")}
`);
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

  it("preserves uniform-scale invariance for monatomic crystals", () => {
    const monatomic = (length: number) =>
      prepared(`data_monatomic
_cell_length_a ${length}
_cell_length_b ${length * 1.2}
_cell_length_c ${length * 1.4}
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
He1 He .1 .2 .3
`);
    const result = compareLocalPacking(monatomic(5), monatomic(10));
    expect(result.reason).toBeUndefined();
    expect(result.score).toBeCloseTo(100, 10);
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

  it("reports incompatible signatures when scaling changes inferred bonds", () => {
    const reference = prepared(`data_inferred_reference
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
C1 C .1 .2 .3
C2 C .2 .2 .3
`);
    const scaledPastCutoff = prepared(`data_inferred_scaled
_cell_length_a 30
_cell_length_b 30
_cell_length_c 30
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
    expect(compareLocalPacking(reference, scaledPastCutoff).reason).toMatch(
      /incompatible/,
    );
  });

  it("limits distinct environments before cubic crystal matching", () => {
    const atLimit = monatomicLine(MAX_DISTINCT_PACKING_ENVIRONMENTS);
    const accepted = compareLocalPacking(atLimit, atLimit, {
      neighborCount: 4,
    });
    expect(accepted.reason).toBeUndefined();
    expect(accepted.environmentsReference).toBe(
      MAX_DISTINCT_PACKING_ENVIRONMENTS,
    );
    expect(accepted.score).toBeCloseTo(100, 10);

    const overLimit = monatomicLine(MAX_DISTINCT_PACKING_ENVIRONMENTS + 1);
    const rejected = compareLocalPacking(overLimit, overLimit, {
      neighborCount: 4,
    });
    expect(rejected.reason).toBe(
      `Packing comparison is limited to ${MAX_DISTINCT_PACKING_ENVIRONMENTS} distinct molecular environments per structure`,
    );
    expect(rejected.environmentsCandidate).toBe(0);
  });

  it("ignores periodic networks removed by the active disorder filter", () => {
    const value = prepared(`data_disordered_network
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_disorder_assembly
_atom_site_disorder_group
C1 C .1 .1 .1 A 1
C2 C .2 .1 .1 A 2
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C2 1_555 1_555
C2 C2 1_555 1_655
`);
    expect(compareLocalPacking(value, value).reason).toMatch(
      /Periodic networks/,
    );
    const filtered = {
      ...value,
      disorderFilter: {
        showCommon: false,
        visibleGroupsByAssembly: { A: ["1"] },
      },
    };
    const result = compareLocalPacking(filtered, filtered);
    expect(result.reason).toBeUndefined();
    expect(result.score).toBeCloseTo(100, 10);
  });

  it("recomputes contiguous lifts after disorder filtering breaks a winding cycle", () => {
    const cyclic = prepared(`data_cycle_break
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_disorder_assembly
_atom_site_disorder_group
A1 C .95 .1 .1 A 2
B1 C .05 .1 .1 A 1
C1 C .15 .1 .1 A 1
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
A1 B1 1_555 1_655
B1 C1 1_555 1_555
C1 A1 1_555 1_555
`);
    expect(cyclic.prepared.components[0].kind).toBe("periodic-network");
    const filtered = {
      ...cyclic,
      disorderFilter: {
        showCommon: false,
        visibleGroupsByAssembly: { A: ["1"] },
      },
    };
    const finiteReference = prepared(`data_cycle_break_reference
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
B1 C .05 .1 .1
C1 C .15 .1 .1
`);
    const geometry = compareLocalPacking(filtered, finiteReference);
    expect(geometry.reason).toBeUndefined();
    expect(geometry.score).toBeCloseTo(100, 10);
    expect(geometry.meanDistanceContribution).toBeCloseTo(0, 12);
    expect(geometry.meanOrientationShapeContribution).toBeCloseTo(0, 12);

    const self = compareLocalPacking(filtered, filtered);
    expect(self.reason).toBeUndefined();
    expect(self.score).toBeCloseTo(100, 12);
  });

  it("ignores hydrogen bonds when hydrogen is excluded", () => {
    const heavyOnly = prepared(`data_heavy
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
C1 C .10 .2 .3
O1 O .22 .2 .3
`);
    const withHydrogen = prepared(`data_hydrogenated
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
C1 C .10 .2 .3
O1 O .22 .2 .3
H1 H .32 .2 .3
`);
    const excluded = compareLocalPacking(heavyOnly, withHydrogen, {
      includeHydrogen: false,
    });
    expect(excluded.reason).toBeUndefined();
    expect(excluded.score).toBeCloseTo(100, 10);
    expect(
      compareLocalPacking(heavyOnly, withHydrogen, { includeHydrogen: true })
        .reason,
    ).toMatch(/incompatible/);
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
