import { describe, expect, it } from "vitest";
import { disorderLabel } from "../../src/app/structureLabels";
import { findContacts } from "../../src/core/contacts";
import {
  buildDisplayStructure,
  buildPreparedStructure,
  defaultPacking,
} from "../../src/core/pipeline";
import { UNASSEMBLED_DISORDER_KEY } from "../../src/core/model";
import { readCif } from "../../src/formats/cif";

const structure = readCif(`data_disorder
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
_atom_site_occupancy
_atom_site_disorder_assembly
_atom_site_disorder_group
C0 C .5 .5 .5 0 . .
C1 C .1 .1 .1 .6 A 1
C2 C .1 .1 .1 .4 A 2
`);

describe("disorder data and filtering", () => {
  it("normalizes missing fields and preserves zero occupancy", () => {
    expect(structure.atoms[0].occupancy).toBe(0);
    expect(structure.atoms[0].disorderAssembly).toBeUndefined();
    expect(structure.atoms[0].disorderGroup).toBeUndefined();
  });

  it("filters visibility without mutating source or prepared data", () => {
    const prepared = buildPreparedStructure(structure);
    const display = buildDisplayStructure(
      structure,
      prepared,
      defaultPacking(structure),
      {
        showCommon: false,
        visibleGroupsByAssembly: { A: ["1"] },
      },
    );
    expect(display.atoms.map((atom) => atom.label)).toEqual(["C1"]);
    expect(structure.atoms).toHaveLength(3);
    expect(prepared.sites).toHaveLength(3);
  });

  it("splits visible fragments when a disorder bridge is hidden", () => {
    const bridged = readCif(`data_hidden_bridge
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
B1 C .2 .1 .1 A 2
C2 C .3 .1 .1 A 1
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
C1 B1
B1 C2
`);
    const prepared = buildPreparedStructure(bridged);
    expect(prepared.components).toHaveLength(1);
    const display = buildDisplayStructure(
      bridged,
      prepared,
      defaultPacking(bridged),
      {
        showCommon: false,
        visibleGroupsByAssembly: { A: ["1"] },
      },
    );
    expect(display.atoms.map((atom) => atom.label)).toEqual(["C1", "C2"]);
    expect(
      new Set(display.atoms.map((atom) => atom.componentInstanceId)).size,
    ).toBe(2);
    const query = {
      elementA: "C",
      elementB: "C",
      minimumDistance: 1.9,
      maximumDistance: 2.1,
      bonded: "exclude" as const,
    };
    expect(
      findContacts(display, { ...query, relation: "intermolecular" }),
    ).toHaveLength(1);
    expect(
      findContacts(display, { ...query, relation: "intramolecular" }),
    ).toEqual([]);
  });

  it("turns a disorder-broken winding component into finite replicas", () => {
    const cyclic = readCif(`data_hidden_cycle_site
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
    const prepared = buildPreparedStructure(cyclic);
    expect(prepared.components[0].kind).toBe("periodic-network");
    const display = buildDisplayStructure(
      cyclic,
      prepared,
      {
        scope: "packing",
        a: { min: 0, max: 1 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      },
      {
        showCommon: false,
        visibleGroupsByAssembly: { A: ["1"] },
      },
    );
    expect(display.atoms).toHaveLength(4);
    expect(display.bonds).toHaveLength(2);
    expect(
      display.atoms.every((atom) => atom.componentKind === "finite-molecule"),
    ).toBe(true);
    expect(
      new Set(display.atoms.map((atom) => atom.componentInstanceId)).size,
    ).toBe(2);
    for (const bond of display.bonds) {
      const atomA = display.atoms[bond.atomAInstanceId];
      const atomB = display.atoms[bond.atomBInstanceId];
      expect(atomA.componentInstanceId).toBe(atomB.componentInstanceId);
      expect(
        Math.hypot(...atomB.cartesian.map((x, i) => x - atomA.cartesian[i])),
      ).toBeCloseTo(1);
      expect(bond.periodicShift).toEqual([0, 0, 0]);
    }
  });

  it("treats disorder groups without an assembly as filterable alternatives", () => {
    const unassembled = readCif(`data_unassembled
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
_atom_site_disorder_group
C1 C .1 .1 .1 1
C2 C .1 .1 .1 2
`);
    const prepared = buildPreparedStructure(unassembled);
    expect(prepared.bonds).toHaveLength(0);
    const display = buildDisplayStructure(
      unassembled,
      prepared,
      defaultPacking(unassembled),
      {
        showCommon: false,
        visibleGroupsByAssembly: { [UNASSEMBLED_DISORDER_KEY]: ["2"] },
      },
    );
    expect(display.atoms.map((atom) => atom.label)).toEqual(["C2"]);
    expect(disorderLabel(display.atoms[0])).toBe("Group 2 (Unassembled)");
  });
});
