import { describe, expect, it } from "vitest";
import { findContacts, findHydrogenBondLike } from "../../src/core/contacts";
import { buildDisplayStructure } from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";
const cif = `data_i
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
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
C1 C .1 .2 .3
O1 O .2 .2 .3
`;
describe("display pipeline", () => {
  it("expands and replicates stable atom keys", () => {
    const s = readCif(cif),
      p = {
        scope: "packing" as const,
        a: { min: -1, max: 1 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      };
    const a = buildDisplayStructure(s, p),
      b = buildDisplayStructure(s, p);
    expect(a.atoms).toHaveLength(12);
    expect(a.atoms.map((x) => x.key)).toEqual(b.atoms.map((x) => x.key));
  });
  it("keeps inferred boundary bonds and periodic contacts in a unit cell", () => {
    const boundary = readCif(`data_boundary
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
C1 C .95 0 0
C2 C .05 0 0
`);
    const display = buildDisplayStructure(boundary, {
      scope: "unit-cell",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.bonds).toHaveLength(1);
    expect(display.bonds[0].cellOffsetB).toEqual([0, 0, 0]);
    expect(display.bonds[0].periodicShift).toEqual([0, 0, 0]);
    const contacts = findContacts(display, {
      elementA: "C",
      elementB: "C",
      minimumDistance: 0,
      maximumDistance: 1.5,
      includeBonded: true,
      intermolecularOnly: false,
    });
    expect(contacts).toHaveLength(1);
    expect(contacts[0].distance).toBeCloseTo(1);
    expect(contacts[0].latticeShift).toEqual([0, 0, 0]);
  });
  it("uses periodic donor and acceptor images for hydrogen-bond geometry", () => {
    const structure = readCif(`data_hbond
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
O1 O .95 0 0
H1 H .05 0 0
O2 O .25 0 0
`);
    const display = buildDisplayStructure(structure, {
      scope: "unit-cell",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    const contacts = findHydrogenBondLike(display);
    expect(contacts).toHaveLength(1);
    expect(contacts[0].distance).toBeCloseTo(2);
    expect(contacts[0].angle).toBeCloseTo(180);
  });
  it("honors explicit CIF bond symmetry cell translations", () => {
    const structure = readCif(`data_explicit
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
C1 C .05 0 0
C2 C .95 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C2 1_555 1_455
`);
    const display = buildDisplayStructure(structure, {
      scope: "unit-cell",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.bonds).toHaveLength(1);
    expect(display.bonds[0].source).toBe("explicit");
    expect(display.bonds[0].cellOffsetB).toEqual([0, 0, 0]);
    expect(display.bonds[0].periodicShift).toEqual([0, 0, 0]);
  });
  it("finds canonical contacts", () => {
    const s = readCif(cif),
      d = buildDisplayStructure(s, {
        scope: "unit-cell",
        a: { min: 0, max: 0 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      });
    const r = findContacts(d, {
      elementA: "C",
      elementB: "O",
      minimumDistance: 0,
      maximumDistance: 2,
      includeBonded: true,
      intermolecularOnly: false,
    });
    expect(r.length).toBeGreaterThan(0);
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
  });
});
