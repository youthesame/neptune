import { describe, expect, it } from "vitest";
import { effectiveAtomColor } from "../../src/core/colors";
import { findContacts, findHydrogenBondLike } from "../../src/core/contacts";
import {
  buildDisplayStructure,
  inferSourceBonds,
} from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";
import { readPdb } from "../../src/formats/pdb";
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
  it.each([
    ["inferred", ""],
    [
      "explicit",
      `loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C1 1_555 1_655`,
    ],
  ])(
    "marks a materialized %s cross-cell network bond as bonded",
    (_source, explicitBond) => {
      const structure = readCif(`data_network
_cell_length_a 1.4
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
${explicitBond}
`);
      const display = buildDisplayStructure(structure, {
        scope: "packing",
        a: { min: 0, max: 1 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      });
      const materialized = display.bonds.find(
        (bond) => bond.atomAInstanceId !== bond.atomBInstanceId,
      );
      expect(materialized?.cellOffsetB).toEqual([0, 0, 0]);
      expect(materialized?.periodicShift).toEqual([0, 0, 0]);
      const query = {
        elementA: "C",
        elementB: "C",
        minimumDistance: 1.3,
        maximumDistance: 1.5,
        relation: "all" as const,
      };
      expect(findContacts(display, { ...query, bonded: "only" })).toHaveLength(
        1,
      );
      expect(findContacts(display, { ...query, bonded: "exclude" })).toEqual(
        [],
      );
    },
  );

  it("replicates identity-only PDB cells and CONECT bonds", () => {
    const structure = readPdb(
      "CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        "HETATM    1  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O\n" +
        "HETATM    2  H1  HOH A   1       0.957   0.000   0.000  1.00  0.00           H\n" +
        "CONECT    1    2\nEND\n",
    );
    const display = buildDisplayStructure(structure, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 1 },
      c: { min: 0, max: 1 },
    });
    expect(display.cell).toBeDefined();
    expect(display.atoms).toHaveLength(16);
    expect(display.bonds).toHaveLength(8);
    expect(
      display.bonds.every(
        (bond) =>
          display.atoms[bond.atomAInstanceId].componentInstanceId ===
          display.atoms[bond.atomBInstanceId].componentInstanceId,
      ),
    ).toBe(true);
    expect(
      new Set(display.atoms.map((atom) => atom.componentReplica.join(",")))
        .size,
    ).toBe(8);
  });

  it("infers and materializes minimum-image PDB bonds without CONECT", () => {
    const structure = readPdb(
      "CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        "HETATM    1  C1  MOL A   1       9.500   0.000   0.000  1.00  0.00           C\n" +
        "HETATM    2  C2  MOL A   1       0.500   0.000   0.000  1.00  0.00           C\n" +
        "END\n",
    );
    expect(structure.atoms.every((atom) => atom.fractional)).toBe(true);
    expect(inferSourceBonds(structure)).toMatchObject([
      { atomA: 0, atomB: 1, periodicShift: [1, 0, 0] },
    ]);
    const display = buildDisplayStructure(structure, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.atoms).toHaveLength(4);
    expect(display.bonds).toHaveLength(2);
    expect(
      new Set(display.atoms.map((atom) => atom.componentTemplateId)).size,
    ).toBe(1);
    const lengths = display.bonds.map((bond) => {
      const atomA = display.atoms[bond.atomAInstanceId];
      const atomB = display.atoms[bond.atomBInstanceId];
      const shift = bond.cellOffsetB ?? [0, 0, 0];
      return Math.hypot(
        atomB.cartesian[0] + shift[0] * 10 - atomA.cartesian[0],
        atomB.cartesian[1] + shift[1] * 10 - atomA.cartesian[1],
        atomB.cartesian[2] + shift[2] * 10 - atomA.cartesian[2],
      );
    });
    expect(lengths).toEqual([1, 1]);
    expect(
      display.bonds.every((bond) => {
        const atomA = display.atoms[bond.atomAInstanceId];
        const atomB = display.atoms[bond.atomBInstanceId];
        return (
          atomA.componentInstanceId === atomB.componentInstanceId &&
          atomA.componentReplica.join(",") ===
            atomB.componentReplica.join(",") &&
          bond.periodicShift?.every((value) => value === 0)
        );
      }),
    ).toBe(true);
    expect(
      findContacts(display, {
        elementA: "C",
        elementB: "C",
        minimumDistance: 0.9,
        maximumDistance: 1.1,
        bonded: "only",
        relation: "intramolecular",
      }),
    ).toHaveLength(2);
    expect(
      findContacts(display, {
        elementA: "C",
        elementB: "C",
        minimumDistance: 0.9,
        maximumDistance: 1.1,
        bonded: "only",
        relation: "intermolecular",
      }),
    ).toEqual([]);
    const firstComponent = display.atoms[0].componentInstanceId;
    expect(
      display.atoms
        .filter((atom) => atom.componentInstanceId === firstComponent)
        .map((atom) =>
          effectiveAtomColor(atom, {}, { [firstComponent]: "#123456" }),
        ),
    ).toEqual(["#123456", "#123456"]);
  });

  it("unwraps explicit PDB CONECT bonds across opposite cell faces", () => {
    const structure = readPdb(
      "CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        "HETATM    1  C1  MOL A   1       9.500   0.000   0.000  1.00  0.00           C\n" +
        "HETATM    2  C2  MOL A   1       0.500   0.000   0.000  1.00  0.00           C\n" +
        "CONECT    1    2\nEND\n",
    );
    expect(inferSourceBonds(structure)).toMatchObject([
      {
        atomA: 0,
        atomB: 1,
        source: "pdb",
        periodicShift: [1, 0, 0],
      },
    ]);
    const display = buildDisplayStructure(structure, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.atoms).toHaveLength(4);
    expect(display.bonds).toHaveLength(2);
    expect(display.bonds.every((bond) => bond.source === "explicit")).toBe(
      true,
    );
    for (const bond of display.bonds) {
      const atomA = display.atoms[bond.atomAInstanceId];
      const atomB = display.atoms[bond.atomBInstanceId];
      expect(atomA.componentInstanceId).toBe(atomB.componentInstanceId);
      expect(atomA.componentReplica).toEqual(atomB.componentReplica);
      expect(
        Math.hypot(...atomB.cartesian.map((x, i) => x - atomA.cartesian[i])),
      ).toBeCloseTo(1);
    }
    expect(
      new Set(display.atoms.map((atom) => atom.componentReplica.join(","))),
    ).toEqual(new Set(["0,0,0", "1,0,0"]));
    expect(
      findContacts(display, {
        elementA: "C",
        elementB: "C",
        minimumDistance: 0.9,
        maximumDistance: 1.1,
        bonded: "only",
        relation: "intramolecular",
      }),
    ).toHaveLength(2);
  });

  it("keeps a winding PDB bond cycle as a periodic network", () => {
    const structure = readPdb(
      "CRYST1    3.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        "HETATM    1  C1  NET A   1       0.000   0.000   0.000  1.00  0.00           C\n" +
        "HETATM    2  C2  NET A   1       1.000   0.000   0.000  1.00  0.00           C\n" +
        "HETATM    3  C3  NET A   1       2.000   0.000   0.000  1.00  0.00           C\n" +
        "CONECT    1    2    3\nCONECT    2    3\nEND\n",
    );
    const display = buildDisplayStructure(structure, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.atoms).toHaveLength(6);
    expect(display.bonds).toHaveLength(6);
    expect(
      display.atoms.every(
        (atom) =>
          atom.componentKind === "periodic-network" &&
          atom.componentNetworkRank === 1,
      ),
    ).toBe(true);
    const lengths = display.bonds.map((bond) => {
      const atomA = display.atoms[bond.atomAInstanceId];
      const atomB = display.atoms[bond.atomBInstanceId];
      const shift = bond.cellOffsetB ?? [0, 0, 0];
      return Math.abs(
        atomB.cartesian[0] + shift[0] * display.cell!.a - atomA.cartesian[0],
      );
    });
    expect(lengths.every((length) => Math.abs(length - 1) < 1e-10)).toBe(true);
    expect(
      display.bonds.some((bond) =>
        bond.periodicShift?.some((value) => value !== 0),
      ),
    ).toBe(true);
    expect(
      display.bonds.some((bond) => {
        const atomA = display.atoms[bond.atomAInstanceId];
        const atomB = display.atoms[bond.atomBInstanceId];
        return atomA.componentReplica[0] !== atomB.componentReplica[0];
      }),
    ).toBe(true);
  });

  it("preserves representable CIF bond offsets in asymmetric-unit display", () => {
    const boundary = readCif(`data_asymmetric_boundary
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
    const boundaryDisplay = buildDisplayStructure(boundary, {
      scope: "asymmetric-unit",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(boundaryDisplay.bonds).toHaveLength(1);
    expect(boundaryDisplay.bonds[0].cellOffsetB).toEqual([-1, 0, 0]);
    expect(boundaryDisplay.bonds[0].periodicShift).toEqual([-1, 0, 0]);
    expect(
      Math.abs(
        boundaryDisplay.atoms[1].cartesian[0] -
          boundaryDisplay.cell!.a -
          boundaryDisplay.atoms[0].cartesian[0],
      ),
    ).toBeCloseTo(1);

    const selfImage = readCif(`data_asymmetric_self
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
loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
_geom_bond_site_symmetry_1
_geom_bond_site_symmetry_2
C1 C1 1_555 1_655
`);
    const selfDisplay = buildDisplayStructure(selfImage, {
      scope: "asymmetric-unit",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(selfDisplay.bonds).toHaveLength(1);
    expect(selfDisplay.bonds[0].atomAInstanceId).toBe(
      selfDisplay.bonds[0].atomBInstanceId,
    );
    expect(selfDisplay.bonds[0].cellOffsetB).toEqual([1, 0, 0]);
    expect(selfDisplay.bonds[0].periodicShift).toEqual([1, 0, 0]);
    expect(selfDisplay.cell!.a).toBeCloseTo(10);
  });

  it("uses the actual identity provenance in asymmetric-unit display", () => {
    const structure = readCif(`data_nonfirst_identity
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_id
_space_group_symop_operation_xyz
1 '-x,y,z'
2 'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 .2 .3
`);
    expect(structure.symmetryOperations[0].sourceExpression).toBe("-x,y,z");
    const identity = structure.symmetryOperations.find(
      (operation) => operation.sourceExpression === "x,y,z",
    )!;
    expect(identity.id).not.toBe(structure.symmetryOperations[0].id);
    const display = buildDisplayStructure(structure, {
      scope: "asymmetric-unit",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.atoms).toHaveLength(1);
    expect(display.atoms[0].key.symmetryOperationId).toBe(identity.id);
    expect(display.atoms[0].representativeSymmetryOperationId).toBe(
      identity.id,
    );
    expect(display.atoms[0].symmetryOperationAliases).toEqual([identity.id]);
  });

  it("uses the injected identity for omitted CIF bond symmetry codes", () => {
    const structure = readCif(`data_omitted_bond_symmetry
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'-x,-y,-z'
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
    expect(structure.symmetryOperations[0].sourceExpression).toBe("x,y,z");
    expect(structure.explicitBonds[0].symmetryA).toBeUndefined();
    expect(structure.explicitBonds[0].symmetryB).toBeUndefined();
    const display = buildDisplayStructure(structure, {
      scope: "asymmetric-unit",
      a: { min: 0, max: 0 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(display.bonds).toHaveLength(1);
    expect(display.bonds[0].source).toBe("explicit");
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
