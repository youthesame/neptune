import { describe, expect, it } from "vitest";
import {
  MAX_DISPLAY_BONDS,
  MAX_EXPLICIT_BOND_ORBIT_CHECKS,
  MAX_FILE_BYTES,
  MAX_SOURCE_BONDS,
  validateFileSize,
} from "../../src/core/limits";
import { findContacts } from "../../src/core/contacts";
import {
  identitySymmetry,
  type CrystalStructure,
  type DisplayStructure,
} from "../../src/core/model";
import {
  buildDisplayStructure,
  buildPreparedStructure,
  calculateDisplayBounds,
  estimateDisplayBondCount,
  inferSourceBonds,
} from "../../src/core/pipeline";
import { readCif, tokenizeCif } from "../../src/formats/cif";
import {
  MAX_CONECT_REFERENCES,
  pdbModelCount,
  readPdb,
} from "../../src/formats/pdb";
import { readXyz } from "../../src/formats/xyz";
import {
  calculateAtomFitPadding,
  groupAtomsByElement,
} from "../../src/viewer/SceneController";

const pdbAtomLine = (serial: number, unique = false) => {
  const atomName = unique ? `C${serial.toString(36)}` : "C";
  const sequence = unique ? serial : 1;
  return `HETATM${String(serial).padStart(5)} ${atomName.padEnd(4)} RES A${String(sequence).padStart(4)}       0.000   0.000   0.000  1.00  0.00           C`;
};

const denseConect = (atomCount: number, referenceCount: number) => {
  const lines: string[] = [];
  let remaining = referenceCount;
  for (let from = 1; from <= atomCount && remaining; from++) {
    let targets: number[] = [];
    for (let to = from + 1; to <= atomCount && remaining; to++) {
      targets.push(to);
      remaining--;
      if (targets.length === 200) {
        lines.push(
          `CONECT${String(from).padStart(5)}${targets.map((target) => String(target).padStart(5)).join("")}`,
        );
        targets = [];
      }
    }
    if (targets.length)
      lines.push(
        `CONECT${String(from).padStart(5)}${targets.map((target) => String(target).padStart(5)).join("")}`,
      );
  }
  if (remaining) throw new Error("Insufficient atoms for dense CONECT fixture");
  return lines;
};

const pdbWithConect = (conect: readonly string[], atomCount = 633) =>
  `${Array.from({ length: atomCount }, (_, index) =>
    pdbAtomLine(index + 1, true),
  ).join("\n")}\n${conect.join("\n")}\n`;

describe("resource safety limits", () => {
  it("rejects oversized files before reading them", () => {
    expect(() => validateFileSize(MAX_FILE_BYTES)).not.toThrow();
    expect(() => validateFileSize(MAX_FILE_BYTES + 1)).toThrow(/20 MiB/);
  });

  it("bounds CIF tokens, symmetry operations, and XYZ source atoms", () => {
    expect(() => tokenizeCif("x ".repeat(250_001))).toThrow(
      /token safety limit/,
    );
    const operations = Array.from({ length: 513 }, () => "'x,y,z'").join("\n");
    expect(() =>
      readCif(`data_many_ops
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
${operations}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0 0 0
`),
    ).toThrow(/512 symmetry-operation/);
    expect(() => readXyz("20001\ntoo many\n")).toThrow(/20,000/);
  });

  it("rejects line-heavy PDB and XYZ input at explicit scan limits", () => {
    const newlinePdb = "\n".repeat(250_000);
    expect(() => pdbModelCount(newlinePdb)).toThrow(/250,000-record/);
    expect(() => readPdb(newlinePdb)).toThrow(/250,000-record/);
    expect(() => pdbModelCount(`REMARK ${"x".repeat(1_025)}`)).toThrow(
      /1,024-character/,
    );
    expect(() => readXyz(`0\n${"x".repeat(1_025)}`)).toThrow(/1,024-character/);
    expect(() => readXyz(`0\r\n\r\n${"\r\n".repeat(4_096)}`)).toThrow(
      /4,096-blank-line/,
    );
  });

  it("indexes 20,000 duplicate CIF labels without quadratic array copying", () => {
    const structure = readCif(`data_duplicate_labels
loop_
_atom_site_label
_atom_site_cartn_x
_atom_site_cartn_y
_atom_site_cartn_z
${"C 0 0 0\n".repeat(20_000)}loop_
_geom_bond_atom_site_label_1
_geom_bond_atom_site_label_2
C C
`);
    expect(structure.atoms).toHaveLength(20_000);
    expect(structure.explicitBonds).toHaveLength(0);
    expect(structure.warnings).toContainEqual(
      expect.objectContaining({ message: "Ignored ambiguous CIF bond C–C" }),
    );
  });

  it("resolves 20,000 same-identity PDB atoms without quadratic grouping", () => {
    const pdb = `${Array.from({ length: 20_000 }, (_, index) =>
      pdbAtomLine(index + 1),
    ).join("\n")}\n`;
    const structure = readPdb(pdb);
    expect(structure.atoms).toHaveLength(1);
    expect(structure.atoms[0].label).toBe("C");
  });

  it("accepts the source-bond limit and rejects the next dense unique CONECT bond", () => {
    const atLimit = readPdb(pdbWithConect(denseConect(633, MAX_SOURCE_BONDS)));
    expect(atLimit.explicitBonds).toHaveLength(MAX_SOURCE_BONDS);
    expect(inferSourceBonds(atLimit)).toHaveLength(MAX_SOURCE_BONDS);
    expect(() =>
      readPdb(pdbWithConect(denseConect(633, MAX_SOURCE_BONDS + 1))),
    ).toThrow(/200,000 source-bond safety limit/);
  });

  it("rejects 633 atoms with 200,000 source bonds replicated across 27 cells before allocation", () => {
    const base = readPdb(
      "CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        `${pdbAtomLine(1)}\n`,
    );
    const structure: CrystalStructure = {
      ...base,
      atoms: Array.from({ length: 633 }, (_, id) => ({
        id,
        sourceIndex: id,
        label: `C${id}`,
        element: "C",
        cartesian: [0, 0, 0] as const,
        occupancy: 1,
      })),
      explicitBonds: Array.from({ length: MAX_SOURCE_BONDS }, (_, id) => ({
        id,
        atomA: 0,
        atomB: 1,
        source: "pdb" as const,
      })),
    };
    expect(() =>
      buildDisplayStructure(structure, {
        scope: "packing",
        a: { min: -1, max: 1 },
        b: { min: -1, max: 1 },
        c: { min: -1, max: 1 },
      }),
    ).toThrow(/500,000 display-bond safety limit/);
  });

  it("accepts a display-bond estimate immediately below the limit", () => {
    const bondsPerCell = Math.floor(MAX_DISPLAY_BONDS / 27);
    expect(estimateDisplayBondCount(bondsPerCell, 27)).toBe(499_986);
    expect(estimateDisplayBondCount(bondsPerCell + 1, 27)).toBe(500_013);
    expect(estimateDisplayBondCount(Number.MAX_SAFE_INTEGER, 2)).toBe(Infinity);
  });

  it("counts duplicate CONECT targets against the processing budget", () => {
    const repeatedLine = `CONECT    1${"    2".repeat(200)}`;
    const atLimit = Array.from(
      { length: MAX_CONECT_REFERENCES / 200 },
      () => repeatedLine,
    );
    expect(readPdb(pdbWithConect(atLimit, 2)).explicitBonds).toHaveLength(1);
    atLimit.push("CONECT    1    2");
    expect(() => readPdb(pdbWithConect(atLimit, 2))).toThrow(
      /1,000,000-reference processing safety limit/,
    );
  });

  it("rejects oversized explicit source-bond arrays before inference", () => {
    const atom = {
      id: 0,
      sourceIndex: 0,
      label: "C1",
      element: "C",
      cartesian: [0, 0, 0] as const,
      occupancy: 1,
    };
    expect(() =>
      inferSourceBonds({
        id: "too-many-bonds",
        metadata: { title: "too-many-bonds" },
        sourceFormat: "pdb",
        symmetryOperations: [identitySymmetry()],
        atoms: [atom],
        explicitBonds: Array.from(
          { length: MAX_SOURCE_BONDS + 1 },
          (_, id) => ({ id, atomA: 0, atomB: 0, source: "pdb" as const }),
        ),
        warnings: [],
      }),
    ).toThrow(/200,000 source-bond safety limit/);
  });

  it("caps bonds produced by automatic source-bond inference", () => {
    const atoms = Array.from({ length: 1_000 }, (_, id) => ({
      id,
      sourceIndex: id,
      label: `C${id}`,
      element: "C",
      cartesian: [id & 1, (id >> 1) & 1, (id >> 2) & 1] as const,
      occupancy: 1,
    }));
    expect(() =>
      inferSourceBonds({
        id: "dense-inference",
        metadata: { title: "dense-inference" },
        sourceFormat: "xyz",
        symmetryOperations: [identitySymmetry()],
        atoms,
        explicitBonds: [],
        warnings: [],
      }),
    ).toThrow(/200,000 source-bond safety limit/);
  });

  it("preserves normal XYZ CRLF and trailing blank-line handling", () => {
    const structure = readXyz("1\r\nwater\r\nO 0 0 0\r\n\r\n");
    expect(structure.atoms).toHaveLength(1);
    expect(structure.metadata.title).toBe("water");
  });

  it("rejects excessive self-image shift enumeration before iteration", () => {
    const structure = readCif(`data_tiny_cell
_cell_length_a .01
_cell_length_b .01
_cell_length_c .01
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
    expect(() => buildPreparedStructure(structure)).toThrow(
      /shift safety limit/,
    );
  });

  it("rejects duplicate explicit bonds across 512 symmetry operations before orbit allocation", () => {
    const parsed = readCif(`data_orbit_budget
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
C1 C 0 0 0
`);
    const symmetryOperations = Array.from({ length: 512 }, (_, id) => ({
      ...identitySymmetry(),
      id,
      sourceOrdinal: id + 1,
      sourceOrdinalAliases: [id + 1],
    }));
    const structure: CrystalStructure = {
      ...parsed,
      symmetryOperations,
      explicitBonds: Array.from(
        {
          length:
            Math.floor(
              MAX_EXPLICIT_BOND_ORBIT_CHECKS / symmetryOperations.length,
            ) + 1,
        },
        (_, id) => ({
          id,
          atomA: 0,
          atomB: 0,
          source: "cif" as const,
        }),
      ),
    };
    expect(() => buildPreparedStructure(structure)).toThrow(
      /2,000,000 orbit-check safety limit/,
    );
  });

  it("calculates bounds for accepted large displays without argument spreading", () => {
    const atoms = Array.from({ length: 150_000 }, (_, instanceId) => ({
      instanceId,
      stableId: `large/${instanceId}@0,0,0`,
      key: {
        sourceAtomId: instanceId,
        symmetryOperationId: 0,
        cellOffset: [0, 0, 0] as const,
      },
      sourceAtomId: instanceId,
      componentId: instanceId,
      representativeSymmetryOperationId: 0,
      symmetryOperationAliases: [0],
      unwrapOffset: [0, 0, 0] as const,
      componentTemplateId: instanceId,
      componentReplica: [0, 0, 0] as const,
      componentInstanceId: `${instanceId}@0,0,0`,
      componentKind: "non-periodic" as const,
      element: "C",
      label: `C${instanceId}`,
      cartesian: [
        instanceId - 75_000,
        instanceId % 17,
        -(instanceId % 19),
      ] as const,
      occupancy: 1,
    }));
    expect(calculateDisplayBounds(atoms)).toEqual({
      min: [-75_000, 0, -18],
      max: [74_999, 16, 0],
    });
  });

  it("groups 50,000 same-element atoms and reduces fit padding linearly", () => {
    const atoms = Array.from({ length: 50_000 }, (_, instanceId) => ({
      instanceId,
      stableId: `same-element/${instanceId}@0,0,0`,
      key: {
        sourceAtomId: instanceId,
        symmetryOperationId: 0,
        cellOffset: [0, 0, 0] as const,
      },
      sourceAtomId: instanceId,
      componentId: instanceId,
      representativeSymmetryOperationId: 0,
      symmetryOperationAliases: [0],
      unwrapOffset: [0, 0, 0] as const,
      componentTemplateId: instanceId,
      componentReplica: [0, 0, 0] as const,
      componentInstanceId: `${instanceId}@0,0,0`,
      componentKind: "non-periodic" as const,
      element: "C",
      label: `C${instanceId}`,
      cartesian: [instanceId, 0, 0] as const,
      occupancy: 1,
    }));
    const groups = groupAtomsByElement(atoms);
    expect(groups.size).toBe(1);
    expect(groups.get("C")).toHaveLength(atoms.length);
    expect(groups.get("C")?.[49_999]).toBe(atoms[49_999]);
    expect(calculateAtomFitPadding(atoms, "space-filling", {})).toBeGreaterThan(
      0.6,
    );
  });

  it("rejects excessive bond and contact pair workloads before iteration", () => {
    const atoms = Array.from({ length: 4_474 }, (_, id) => ({
      id,
      sourceIndex: id,
      label: `C${id}`,
      element: "C",
      cartesian: [0, 0, 0] as const,
      occupancy: 1,
    }));
    const structure: CrystalStructure = {
      id: "large",
      metadata: { title: "large" },
      sourceFormat: "xyz",
      symmetryOperations: [identitySymmetry()],
      atoms,
      explicitBonds: [],
      warnings: [],
    };
    expect(() => inferSourceBonds(structure)).toThrow(/pair safety limit/);

    const displayAtoms = atoms.slice(0, 3_164).map((atom, instanceId) => ({
      instanceId,
      key: {
        sourceAtomId: atom.id,
        symmetryOperationId: 0,
        cellOffset: [0, 0, 0] as const,
      },
      stableId: `large/${atom.id}@0,0,0`,
      sourceAtomId: atom.id,
      componentId: atom.id,
      representativeSymmetryOperationId: 0,
      symmetryOperationAliases: [0],
      unwrapOffset: [0, 0, 0] as const,
      componentTemplateId: atom.id,
      componentReplica: [0, 0, 0] as const,
      componentInstanceId: `${atom.id}@0,0,0`,
      componentKind: "non-periodic" as const,
      element: atom.element,
      label: atom.label,
      cartesian: atom.cartesian,
      occupancy: 1,
    }));
    const display: DisplayStructure = {
      sourceStructureId: structure.id,
      atoms: displayAtoms,
      bonds: [],
      bounds: { min: [0, 0, 0], max: [0, 0, 0] },
      packing: {
        scope: "asymmetric-unit",
        a: { min: 0, max: 0 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      },
      warnings: [],
    };
    expect(
      findContacts(display, {
        elementA: "*",
        elementB: "*",
        minimumDistance: 0,
        maximumDistance: 1,
        includeBonded: true,
        intermolecularOnly: false,
      }),
    ).toHaveLength(10_000);
    expect(() =>
      findContacts(display, {
        elementA: "N",
        elementB: "N",
        minimumDistance: 0,
        maximumDistance: 1,
        includeBonded: true,
        intermolecularOnly: false,
      }),
    ).toThrow(/pair safety limit/);
  });
});
