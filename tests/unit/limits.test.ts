import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, validateFileSize } from "../../src/core/limits";
import { findContacts } from "../../src/core/contacts";
import {
  identitySymmetry,
  type CrystalStructure,
  type DisplayStructure,
} from "../../src/core/model";
import {
  calculateDisplayBounds,
  inferSourceBonds,
} from "../../src/core/pipeline";
import { readCif, tokenizeCif } from "../../src/formats/cif";
import { readXyz } from "../../src/formats/xyz";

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
