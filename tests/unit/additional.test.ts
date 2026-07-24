import { afterEach, describe, expect, it, vi } from "vitest";
import {
  contactsToCsv,
  findContacts,
  findHydrogenBondLike,
} from "../../src/core/contacts";
import {
  getElement,
  inferElementFromLabel,
  normalizeElement,
} from "../../src/core/elements";
import {
  angle,
  createCell,
  distance,
  rational,
  torsion,
} from "../../src/core/math";
import {
  buildDisplayStructure,
  defaultPacking,
  estimateAtomCount,
  inferSourceBonds,
} from "../../src/core/pipeline";
import { identitySymmetry, type CrystalStructure } from "../../src/core/model";
import {
  detectFormat,
  loadStructure,
  writeDisplayXyz,
  writeExpandedCif,
  writeSourceCif,
} from "../../src/formats";
import { parseCif, usableCifBlocks } from "../../src/formats/cif";
import { pdbModelCount, readPdb, writePdb } from "../../src/formats/pdb";
import { writeXyz } from "../../src/formats/xyz";
import {
  disorderLabel,
  symmetryOperationLabel,
} from "../../src/app/structureLabels";
import { StructureWorkerClient } from "../../src/workers/client";
import type { WorkerRequest } from "../../src/workers/protocol";

const xyz = "3\nwater\nO 0 0 0 extra\nH .957 0 0\nH -.24 .927 0\n";
const base: CrystalStructure = {
  id: "base",
  metadata: { title: "base" },
  sourceFormat: "xyz",
  symmetryOperations: [identitySymmetry()],
  atoms: [
    {
      id: 0,
      sourceIndex: 0,
      label: "O",
      element: "O",
      cartesian: [0, 0, 0],
      occupancy: 1,
    },
    {
      id: 1,
      sourceIndex: 1,
      label: "H",
      element: "H",
      cartesian: [0.96, 0, 0],
      occupancy: 1,
    },
    {
      id: 2,
      sourceIndex: 2,
      label: "N",
      element: "N",
      cartesian: [2.7, 0.1, 0],
      occupancy: 1,
    },
  ],
  explicitBonds: [{ id: 0, atomA: 0, atomB: 1, source: "pdb" }],
  warnings: [],
};

describe("format utility branches", () => {
  it("detects all formats by extension and content", () => {
    expect(detectFormat("a.CIF", "x")).toBe("cif");
    expect(detectFormat("a.ent", "x")).toBe("pdb");
    expect(detectFormat("a.xyz", "x")).toBe("xyz");
    expect(detectFormat("a", "data_x")).toBe("cif");
    expect(detectFormat("a", "ATOM      1")).toBe("pdb");
    expect(detectFormat("a", "2\nx\nH 0 0 0")).toBe("xyz");
    expect(() => detectFormat("a", "unknown")).toThrow();
  });
  it("loads and writes XYZ", () => {
    const s = loadStructure(xyz, "water.xyz");
    expect(s.warnings).toHaveLength(1);
    const d = buildDisplayStructure(s, defaultPacking(s));
    expect(writeDisplayXyz(d)).toContain("3\nVisible");
    expect(writeXyz(s.atoms, "test")).toContain("test");
  });
  it("writes normalized source and expanded CIF", () => {
    const text =
      "data_x\n_cell_length_a 2\n_cell_length_b 3\n_cell_length_c 4\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_space_group_symop_operation_xyz\n'x,y,z'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0 0 0\n";
    const s = loadStructure(text, "x.cif");
    const d = buildDisplayStructure(s, {
      scope: "packing",
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    });
    expect(writeSourceCif(s)).toContain("_space_group_symop_id");
    expect(writeExpandedCif(s, d)).toContain("_cell_length_a 4");
  });
  it("handles CIF blocks and scalar syntax", () => {
    const text =
      "data_one\n_title one\ndata_two\nloop_\n_atom_site_label\n_atom_site_cartn_x\n_atom_site_cartn_y\n_atom_site_cartn_z\nC1 0 0 0\n";
    expect(parseCif(text)).toHaveLength(2);
    expect(usableCifBlocks(text)).toEqual(["two"]);
  });
  it("warns and ignores invalid or duplicate declared symmetry IDs", () => {
    const structure = loadStructure(
      `data_symmetry_ids
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_id
_space_group_symop_operation_xyz
bad 'x,y,z'
3 '-x,y,z'
3 'x,-y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C .1 .1 .1
`,
      "ids.cif",
    );
    expect(
      structure.warnings.some((warning) =>
        warning.message.includes("invalid declared ID 'bad'"),
      ),
    ).toBe(true);
    expect(
      structure.warnings.some((warning) =>
        warning.message.includes("duplicate symmetry operation ID 3"),
      ),
    ).toBe(true);
    expect(
      structure.symmetryOperations.some(
        (operation) => operation.sourceOrdinal === 3,
      ),
    ).toBe(true);
  });

  it("parses models and alternate locations", () => {
    const pdb =
      "MODEL        1\nHETATM    1  C  ARES A   1       0.000   0.000   0.000  0.40  0.00           C\nHETATM    2  C  BRES A   1       1.000   0.000   0.000  0.60  0.00           C\nENDMDL\nMODEL        2\nHETATM    3  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O\nENDMDL\n";
    expect(pdbModelCount(pdb)).toBe(2);
    expect(readPdb(pdb, "x", 2).atoms).toHaveLength(1);
    expect(writePdb(base.atoms, base.explicitBonds)).toContain("CONECT");
  });
});

describe("analysis and utility branches", () => {
  it("normalizes known and unknown elements", () => {
    expect(normalizeElement("cl")).toBe("Cl");
    expect(normalizeElement("Qq")).toBe("X");
    expect(inferElementFromLabel("12Na1")).toBe("Na");
    expect(getElement("Qq").vdw).toBe(1.8);
  });
  it("labels symmetry provenance and unassembled disorder", () => {
    const sourceOperation = {
      ...identitySymmetry(),
      id: 7,
      sourceOrdinal: 3,
      sourceOrdinalAliases: [3, 5],
    };
    expect(
      symmetryOperationLabel(
        { symmetryOperations: [sourceOperation] },
        { representativeSymmetryOperationId: 7 },
      ),
    ).toBe("3 (aliases: 5)");
    expect(
      symmetryOperationLabel(
        {
          symmetryOperations: [
            {
              ...identitySymmetry(),
              sourceOrdinal: 0,
              sourceOrdinalAliases: [],
            },
          ],
        },
        { representativeSymmetryOperationId: 0 },
      ),
    ).toBe("Synthesized identity");
    expect(
      symmetryOperationLabel(
        {
          symmetryOperations: [identitySymmetry()],
          spaceGroup: { operationsSource: "identity-fallback" },
        },
        { representativeSymmetryOperationId: 0 },
      ),
    ).toBe("Identity fallback");
    expect(
      disorderLabel({ disorderGroup: "2", disorderAssembly: undefined }),
    ).toBe("Group 2 (Unassembled)");
    expect(disorderLabel({})).toBe("Common");
  });

  it("covers rational and invalid measurements", () => {
    expect(rational("-2/-4")).toEqual({ numerator: 1, denominator: 2 });
    expect(() => rational("1/0")).toThrow();
    expect(distance([0, 0, 0], [1, 0, 0])).toEqual({ valid: true, value: 1 });
    expect(angle([0, 0, 0], [0, 0, 0], [1, 0, 0]).valid).toBe(false);
    expect(torsion([0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]).valid).toBe(
      false,
    );
  });
  it("estimates, infers, and rejects excessive packing", () => {
    expect(inferSourceBonds(base)).toHaveLength(1);
    expect(
      estimateAtomCount(base, {
        scope: "packing",
        a: { min: 0, max: 1 },
        b: { min: 0, max: 1 },
        c: { min: 0, max: 1 },
      }),
    ).toBe(24);
    expect(() =>
      buildDisplayStructure(base, {
        scope: "packing",
        a: { min: 0, max: 1 },
        b: { min: 0, max: 1 },
        c: { min: 0, max: 1 },
      }),
    ).not.toThrow();
    const manyOperations = {
      ...base,
      symmetryOperations: Array.from({ length: 20 }, (_, id) => ({
        ...identitySymmetry(),
        id,
      })),
    };
    expect(() =>
      buildDisplayStructure(manyOperations, {
        scope: "packing",
        a: { min: -10, max: 10 },
        b: { min: -10, max: 10 },
        c: { min: -10, max: 10 },
      }),
    ).toThrow(/500,000/);
    expect(() =>
      buildDisplayStructure(base, {
        scope: "packing",
        a: { min: 1, max: 0 },
        b: { min: 0, max: 0 },
        c: { min: 0, max: 0 },
      }),
    ).toThrow();
  });
  it("filters contacts and finds explicit-H geometry", () => {
    const d = buildDisplayStructure(base, defaultPacking(base));
    expect(
      findContacts(d, {
        elementA: "*",
        elementB: "*",
        minimumDistance: 0,
        maximumDistance: 4,
        includeBonded: false,
        intermolecularOnly: false,
        mode: "vdw",
        vdwTolerance: 1,
      }).length,
    ).toBeGreaterThan(0);
    expect(
      findHydrogenBondLike(d, {
        maxDistance: 2.5,
        minAngle: 100,
        intermolecularOnly: false,
      }),
    ).toHaveLength(1);
    expect(() =>
      findContacts(d, {
        elementA: "*",
        elementB: "*",
        minimumDistance: 5,
        maximumDistance: 2,
        includeBonded: true,
        intermolecularOnly: false,
      }),
    ).toThrow();
  });
  it("uses the configured cutoff equally for hydrogen and deuterium", () => {
    const deuterated: CrystalStructure = {
      ...base,
      atoms: [
        { ...base.atoms[0], label: "O1", element: "O", cartesian: [0, 0, 0] },
        { ...base.atoms[1], label: "D1", element: "D", cartesian: [1, 0, 0] },
        { ...base.atoms[2], label: "O2", element: "O", cartesian: [4, 0, 0] },
      ],
    };
    const display = buildDisplayStructure(
      deuterated,
      defaultPacking(deuterated),
    );
    expect(findHydrogenBondLike(display)).toHaveLength(0);
  });
  it("quotes CSV cells and neutralizes spreadsheet formulas", () => {
    const display = buildDisplayStructure(base, defaultPacking(base));
    const contact = findContacts(display, {
      elementA: "*",
      elementB: "*",
      minimumDistance: 0,
      maximumDistance: 4,
      includeBonded: true,
      intermolecularOnly: false,
    })[0];
    const csv = contactsToCsv([
      {
        ...contact,
        labelA: '=WEBSERVICE("https://example.test")',
        labelB: "a,b",
        gap: -0.2,
      },
      {
        ...contact,
        id: `${contact.id}:nonfinite`,
        gap: Number.NaN,
      },
    ]);
    expect(csv).toContain('"\'=WEBSERVICE(""https://example.test"")"');
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"-0.2"');
    expect(csv).not.toContain('"\'-0.2"');
    expect(csv.trimEnd().endsWith(',""')).toBe(true);
  });
  it("caps contact output for dense adversarial inputs", () => {
    const dense: CrystalStructure = {
      ...base,
      explicitBonds: [],
      atoms: Array.from({ length: 142 }, (_, id) => ({
        id,
        sourceIndex: id,
        label: `C${id}`,
        element: "C",
        cartesian: [0, 0, 0] as const,
        occupancy: 1,
      })),
    };
    const display = buildDisplayStructure(dense, defaultPacking(dense));
    const contacts = findContacts(display, {
      elementA: "*",
      elementB: "*",
      minimumDistance: 0,
      maximumDistance: 1,
      includeBonded: true,
      intermolecularOnly: false,
    });
    expect(contacts).toHaveLength(10_000);
  });
  it("constructs a valid unit cell", () => {
    expect(createCell(2, 3, 4, 90, 90, 120).volume).toBeGreaterThan(20);
  });
});

describe("structure worker lifecycle", () => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    messages: unknown[] = [];
    terminated = false;

    constructor() {
      FakeWorker.instances.push(this);
    }
    postMessage(message: unknown) {
      this.messages.push(message);
    }
    terminate() {
      this.terminated = true;
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.instances = [];
  });

  it("replays unrelated pending work after a semantic cancel", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const client = new StructureWorkerClient();
    const prepared = {
      sourceStructureId: base.id,
      sites: [],
      bonds: [],
      components: [],
      warnings: [],
    };
    const display = buildDisplayStructure(base, defaultPacking(base));
    const requests = [
      {
        requestId: "parse",
        type: "parse",
        format: "xyz",
        filename: "queued.xyz",
        text: "1\nqueued\nC 0 0 0\n",
      },
      {
        requestId: "build",
        type: "build-display",
        structure: base,
        settings: defaultPacking(base),
      },
      {
        requestId: "compare",
        type: "compare-packing",
        reference: { structure: base, prepared },
        candidate: { structure: base, prepared },
      },
      {
        requestId: "contact",
        type: "find-contacts",
        display,
        query: {
          minimumDistance: 0,
          maximumDistance: 4,
        },
      },
    ] as WorkerRequest[];
    const parse = client.request(requests[0]);
    const build = client.request(requests[1]);
    const compare = client.request(requests[2]);
    const contact = client.request(requests[3]);

    client.cancel("contact");
    await expect(contact).rejects.toThrow(/superseded/);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(2);
    expect(
      FakeWorker.instances[1].messages.map(
        (message) => (message as WorkerRequest).requestId,
      ),
    ).toEqual(["parse", "build", "compare"]);

    for (const requestId of ["parse", "build", "compare"])
      FakeWorker.instances[1].onmessage?.({
        data: {
          requestId,
          type: "result",
          value: `${requestId}-complete`,
        },
      } as MessageEvent);
    await expect(parse).resolves.toBe("parse-complete");
    await expect(build).resolves.toBe("build-complete");
    await expect(compare).resolves.toBe("compare-complete");

    client.dispose();
    expect(FakeWorker.instances[1].terminated).toBe(true);
    await expect(
      client.request({
        requestId: "disposed",
        type: "inspect-file",
        format: "cif",
        text: "",
      }),
    ).rejects.toThrow(/disposed/);
  });
});
