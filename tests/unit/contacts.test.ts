import { describe, expect, it } from "vitest";
import { findContacts, findHydrogenBondLike } from "../../src/core/contacts";
import type { DisplayAtom, DisplayStructure } from "../../src/core/model";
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

const syntheticDisplay = (
  atoms: readonly Pick<DisplayAtom, "element" | "cartesian" | "formalCharge">[],
  bonds: readonly (readonly [number, number])[],
): DisplayStructure => ({
  sourceStructureId: "synthetic-contacts",
  atoms: atoms.map((atom, instanceId) => ({
    instanceId,
    stableId: `synthetic/${instanceId}@0,0,0`,
    key: {
      sourceAtomId: instanceId,
      symmetryOperationId: 0,
      cellOffset: [0, 0, 0],
    },
    sourceAtomId: instanceId,
    componentId: instanceId,
    representativeSymmetryOperationId: 0,
    symmetryOperationAliases: [0],
    unwrapOffset: [0, 0, 0],
    componentTemplateId: instanceId,
    componentReplica: [0, 0, 0],
    componentInstanceId: `${instanceId}@0,0,0`,
    componentKind: "non-periodic",
    element: atom.element,
    label: `${atom.element}${instanceId}`,
    cartesian: atom.cartesian,
    occupancy: 1,
    formalCharge: atom.formalCharge,
  })),
  bonds: bonds.map(([atomAInstanceId, atomBInstanceId], id) => ({
    id,
    atomAInstanceId,
    atomBInstanceId,
    source: "inferred",
    periodicShift: [0, 0, 0],
  })),
  bounds: { min: [0, 0, 0], max: [0, 0, 0] },
  packing: {
    scope: "asymmetric-unit",
    a: { min: 0, max: 0 },
    b: { min: 0, max: 0 },
    c: { min: 0, max: 0 },
  },
  warnings: [],
});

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

  it("honors exclude, all, and only for bonded hydrogen-bond candidates", () => {
    const bondedCandidate = readCif(`data_bonded_hydrogen_bond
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
O1 O .1 0 0
H1 H .2 0 0
F1 F .3 0 0
`);
    const display = buildDisplayStructure(
      bondedCandidate,
      defaultPacking(bondedCandidate),
    );
    expect(findHydrogenBondLike(display, { bonded: "exclude" })).toEqual([]);
    expect(findHydrogenBondLike(display, { bonded: "all" })).toHaveLength(1);
    const only = findHydrogenBondLike(display, { bonded: "only" });
    expect(only).toHaveLength(1);
    expect(only[0].bonded).toBe(true);

    const donorAcceptorBonded = readCif(`data_bonded_donor_acceptor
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
O1 O .1 0 0
H1 H .2 0 0
F1 F .35 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_distance
O1 H1 1.0
O1 F1 2.5
`);
    const donorAcceptorDisplay = buildDisplayStructure(
      donorAcceptorBonded,
      defaultPacking(donorAcceptorBonded),
    );
    expect(
      findHydrogenBondLike(donorAcceptorDisplay, { bonded: "exclude" }),
    ).toEqual([]);
    expect(
      findHydrogenBondLike(donorAcceptorDisplay, { bonded: "all" }),
    ).toHaveLength(1);
    expect(
      findHydrogenBondLike(donorAcceptorDisplay, { bonded: "only" }),
    ).toHaveLength(1);
  });

  it("treats periodic-network images as intramolecular", () => {
    const network = readCif(`data_periodic_contact
_cell_length_a 1.4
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
`);
    const display = buildDisplayStructure(network, defaultPacking(network));
    const query = {
      elementA: "C",
      elementB: "C",
      minimumDistance: 1.3,
      maximumDistance: 1.5,
      bonded: "all" as const,
    };
    const intramolecular = findContacts(display, {
      ...query,
      relation: "intramolecular",
    });
    expect(intramolecular).toHaveLength(1);
    expect(intramolecular[0].latticeShift).not.toEqual([0, 0, 0]);
    expect(intramolecular[0].intermolecular).toBe(false);
    expect(
      findContacts(display, { ...query, relation: "intermolecular" }),
    ).toEqual([]);

    const hydrogenBondNetwork = readCif(`data_periodic_hbond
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
O1 O .8 0 0
H1 H .9 0 0
O2 O .1 0 0
C1 C .4 0 0
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
O1 H1 1_555 1_555
O2 C1 1_555 1_555
C1 O1 1_555 1_555
C1 C1 1_555 1_655
`);
    const hydrogenBondDisplay = buildDisplayStructure(
      hydrogenBondNetwork,
      defaultPacking(hydrogenBondNetwork),
    );
    const hydrogenBonds = findHydrogenBondLike(hydrogenBondDisplay, {
      relation: "intramolecular",
    });
    expect(hydrogenBonds).toHaveLength(1);
    expect(hydrogenBonds[0].latticeShift).not.toEqual([0, 0, 0]);
    expect(hydrogenBonds[0].intermolecular).toBe(false);
    expect(
      findHydrogenBondLike(hydrogenBondDisplay, {
        relation: "intermolecular",
      }),
    ).toEqual([]);
  });

  it("rejects a concentrated hydrogen-bond adjacency before pair generation", () => {
    const neighborCount = 4_097;
    const display = syntheticDisplay(
      [
        { element: "H", cartesian: [0, 0, 0], formalCharge: undefined },
        ...Array.from({ length: neighborCount }, () => ({
          element: "C",
          cartesian: [1, 0, 0] as const,
          formalCharge: undefined,
        })),
      ],
      Array.from(
        { length: neighborCount },
        (_, index) => [0, index + 1] as const,
      ),
    );
    expect(() => findHydrogenBondLike(display)).toThrow(
      /4,096 bonded-neighbor-per-atom safety limit/,
    );
  });

  it("rejects concentrated acceptor candidates for one hydrogen without truncation", () => {
    const acceptorCount = 4_097;
    const display = syntheticDisplay(
      [
        { element: "H", cartesian: [0, 0, 0], formalCharge: undefined },
        { element: "O", cartesian: [-1, 0, 0], formalCharge: 1 },
        ...Array.from({ length: acceptorCount }, () => ({
          element: "F",
          cartesian: [1, 0, 0] as const,
          formalCharge: undefined,
        })),
      ],
      [[0, 1]],
    );
    expect(() => findHydrogenBondLike(display)).toThrow(
      /4,096 acceptor-candidates-per-hydrogen safety limit/,
    );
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
