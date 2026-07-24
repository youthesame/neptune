import { describe, expect, it } from "vitest";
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
  });
});
