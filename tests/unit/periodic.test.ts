import { describe, expect, it } from "vitest";
import { norm, sub } from "../../src/core/math";
import {
  buildDisplayStructure,
  buildPreparedStructure,
} from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";

const header = `
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
`;
const unitPacking = {
  scope: "unit-cell" as const,
  a: { min: 0, max: 0 },
  b: { min: 0, max: 0 },
  c: { min: 0, max: 0 },
};

describe("periodic molecular graph", () => {
  it("unwraps a boundary-crossing molecule and removes renderer offsets", () => {
    const structure = readCif(`data_boundary${header}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .95 0 0
C2 C .05 0 0
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.components).toHaveLength(1);
    expect(prepared.components[0].networkRank).toBe(0);
    expect(prepared.bonds[0].shiftAToB).toEqual([1, 0, 0]);
    const display = buildDisplayStructure(structure, prepared, unitPacking);
    expect(
      norm(sub(display.atoms[1].cartesian, display.atoms[0].cartesian)),
    ).toBeCloseTo(1);
    expect(display.bonds[0].cellOffsetA).toEqual([0, 0, 0]);
    expect(display.bonds[0].cellOffsetB).toEqual([0, 0, 0]);
  });

  it("propagates cumulative minimum-image shifts through three atoms", () => {
    const structure = readCif(`data_three${header}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .92 0 0
C2 C .04 0 0
C3 C .16 0 0
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.components).toHaveLength(1);
    const offsets = prepared.components[0].sites.map(
      (site) => site.unwrapOffset[0],
    );
    expect(Math.max(...offsets) - Math.min(...offsets)).toBe(1);
    const display = buildDisplayStructure(structure, prepared, unitPacking);
    expect(display.bonds).toHaveLength(2);
    expect(
      display.bonds.every((bond) => bond.cellOffsetB?.every((x) => x === 0)),
    ).toBe(true);
    expect(
      Math.max(
        ...display.bonds.map((bond) =>
          norm(
            sub(
              display.atoms[bond.atomAInstanceId].cartesian,
              display.atoms[bond.atomBInstanceId].cartesian,
            ),
          ),
        ),
      ),
    ).toBeCloseTo(1.2);
  });

  it("classifies a winding quotient cycle as a periodic network", () => {
    const structure = readCif(`data_chain${header}
loop_
_space_group_symop_operation_xyz
'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C1 1_555 1_655
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.components[0].kind).toBe("periodic-network");
    expect(prepared.components[0].networkRank).toBe(1);
    expect(prepared.bonds[0].shiftAToB).toEqual([1, 0, 0]);
  });

  it("uses actual identity for an omitted explicit-bond endpoint", () => {
    const structure = readCif(`data_partial_symmetry
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'-x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 0 0
C2 C .2 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_2
C1 C2 1_555
`);
    expect(structure.symmetryOperations[0].sourceOrdinal).toBe(0);
    expect(structure.explicitBonds[0].symmetryA).toBeUndefined();
    expect(structure.explicitBonds[0].symmetryB).toEqual({
      operationOrdinal: 1,
      cellOffset: [0, 0, 0],
    });
    const prepared = buildPreparedStructure(structure);
    const sites = new Map(prepared.sites.map((site) => [site.id, site]));
    expect(
      prepared.bonds
        .filter((bond) => bond.source === "explicit")
        .map((bond) => {
          const a = sites.get(bond.siteA)!.wrappedFractional[0];
          const b = sites.get(bond.siteB)!.wrappedFractional[0];
          return `${a.toFixed(1)}:${b.toFixed(1)}`;
        })
        .sort(),
    ).toEqual(["0.1:0.8", "0.9:0.2"]);
  });

  it("resolves non-sequential declared symmetry operation IDs", () => {
    const structure = readCif(`data_declared_symmetry_ids
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_id
_space_group_symop_operation_xyz
3 'x,y,z'
7 '-x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 0 0
C2 C .2 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_2
C1 C2 7
`);
    expect(
      structure.symmetryOperations.map((operation) => operation.sourceOrdinal),
    ).toEqual([3, 7]);
    const prepared = buildPreparedStructure(structure);
    const sites = new Map(prepared.sites.map((site) => [site.id, site]));
    expect(
      prepared.bonds
        .filter((bond) => bond.source === "explicit")
        .map((bond) => {
          const a = sites.get(bond.siteA)!.wrappedFractional[0];
          const b = sites.get(bond.siteB)!.wrappedFractional[0];
          return `${a.toFixed(1)}:${b.toFixed(1)}`;
        })
        .sort(),
    ).toEqual(["0.1:0.8", "0.9:0.2"]);
  });

  it("accepts an integer-translated identity for omitted bond symmetry", () => {
    const structure = readCif(`data_integer_identity
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x+1,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 0 0
C2 C .2 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
C1 C2
`);
    expect(structure.symmetryOperations).toHaveLength(1);
    expect(structure.symmetryOperations[0].sourceExpression).toBe("x+1,y,z");
    const prepared = buildPreparedStructure(structure);
    expect(
      prepared.bonds.filter((bond) => bond.source === "explicit"),
    ).toHaveLength(1);
  });

  it("infers every independent bond to a site's periodic images", () => {
    const structure = readCif(`data_self_image
_cell_length_a 1.4
_cell_length_b 1.4
_cell_length_c 1.4
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0 0 0
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.bonds).toHaveLength(3);
    expect(prepared.bonds.every((bond) => bond.siteA === bond.siteB)).toBe(
      true,
    );
    expect(
      prepared.bonds.map((bond) =>
        bond.shiftAToB.map((value) => Math.abs(value)),
      ),
    ).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    expect(prepared.components[0].kind).toBe("periodic-network");
    expect(prepared.components[0].networkRank).toBe(3);
  });

  it("retains both covalent images of a distinct-site chain pair", () => {
    const structure = readCif(`data_distinct_chain
_cell_length_a 2.8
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
C1 C 0 0 0
C2 C .5 0 0
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.bonds).toHaveLength(2);
    expect(
      prepared.bonds.map((bond) => bond.shiftAToB[0]).sort((a, b) => a - b),
    ).toEqual([-1, 0]);
    expect(prepared.components[0].kind).toBe("periodic-network");
    expect(prepared.components[0].networkRank).toBe(1);
  });

  it("retains inferred shifts alongside an explicit edge for the same site pair", () => {
    const structure = readCif(`data_explicit_and_inferred_chain
_cell_length_a 2.8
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
C1 C 0 0 0
C2 C .5 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C2 1_555 1_555
`);
    const prepared = buildPreparedStructure(structure);
    expect(
      prepared.bonds.map((bond) => ({
        source: bond.source,
        shift: bond.shiftAToB,
      })),
    ).toEqual([
      { source: "explicit", shift: [0, 0, 0] },
      { source: "inferred", shift: [-1, 0, 0] },
    ]);
    expect(
      new Set(
        prepared.bonds.map(
          (bond) => `${bond.siteA}:${bond.siteB}:${bond.shiftAToB.join(",")}`,
        ),
      ).size,
    ).toBe(prepared.bonds.length);
    expect(prepared.components[0].kind).toBe("periodic-network");
    expect(prepared.components[0].networkRank).toBe(1);
  });

  it("infers a multi-direction network from all distinct-site images", () => {
    const structure = readCif(`data_distinct_network
_cell_length_a 2.8
_cell_length_b 2.8
_cell_length_c 2.8
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C0 C 0 0 0
CX C .5 0 0
CY C 0 .5 0
CZ C 0 0 .5
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.bonds).toHaveLength(6);
    expect(prepared.components).toHaveLength(1);
    expect(prepared.components[0].kind).toBe("periodic-network");
    expect(prepared.components[0].networkRank).toBe(3);
  });

  it("retains special-position operation aliases", () => {
    const structure = readCif(`data_special${header}
loop_
_space_group_symop_operation_xyz
'x,y,z'
'-x,-y,-z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0 0 0
`);
    const prepared = buildPreparedStructure(structure);
    expect(prepared.sites).toHaveLength(1);
    expect(prepared.sites[0].symmetryOperationAliases).toEqual([0, 1]);
  });

  it("replicates whole finite components", () => {
    const structure = readCif(`data_pack${header}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .95 0 0
C2 C .05 0 0
`);
    const prepared = buildPreparedStructure(structure);
    const display = buildDisplayStructure(structure, prepared, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.atoms).toHaveLength(4);
    expect(
      new Set(display.atoms.map((atom) => atom.componentInstanceId)).size,
    ).toBe(2);
    expect(display.bonds).toHaveLength(2);
    expect(
      display.bonds.every(
        (bond) =>
          display.atoms[bond.atomAInstanceId].componentInstanceId ===
          display.atoms[bond.atomBInstanceId].componentInstanceId,
      ),
    ).toBe(true);
  });
});
