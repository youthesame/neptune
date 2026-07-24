import { describe, expect, it } from "vitest";
import { findContacts, findHydrogenBondLike } from "../../src/core/contacts";
import { buildDisplayStructure, defaultPacking } from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";

const structure = readCif(`data_contacts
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

describe("contact presets", () => {
  it("uses strict vdW gap and reports radius sum", () => {
    const display = buildDisplayStructure(structure, defaultPacking(structure));
    const contacts = findContacts(display, {
      elementA: "H",
      elementB: "O",
      minimumDistance: 0,
      maximumDistance: 3,
      bonded: "exclude",
      relation: "intermolecular",
      mode: "vdw",
      vdwTolerance: 0,
    });
    expect(contacts).toHaveLength(1);
    expect(contacts[0].distance).toBeCloseTo(2);
    expect(contacts[0].radiusSum).toBeCloseTo(2.72);
    expect(contacts[0].gap).toBeCloseTo(-0.72);
  });

  it("applies the documented explicit-H geometry", () => {
    const display = buildDisplayStructure(structure, defaultPacking(structure));
    const contacts = findHydrogenBondLike(display);
    expect(contacts).toHaveLength(1);
    expect(contacts[0].distance).toBeCloseTo(2);
    expect(contacts[0].donorAcceptorDistance).toBeCloseTo(3);
    expect(contacts[0].angle).toBeCloseTo(180);
    expect(() => findHydrogenBondLike(display, { minAngle: 181 })).toThrow();
  });

  it("supports stable atom-ID pair sides", () => {
    const display = buildDisplayStructure(structure, defaultPacking(structure));
    const hydrogen = display.atoms.find((atom) => atom.element === "H")!;
    const acceptor = display.atoms.find((atom) => atom.label === "O2")!;
    const contacts = findContacts(display, {
      stableAtomIdsA: [hydrogen.stableId],
      stableAtomIdsB: [acceptor.stableId],
      minimumDistance: 1.9,
      maximumDistance: 2.1,
      bonded: "exclude",
      relation: "all",
    });
    expect(contacts).toHaveLength(1);
  });
});
