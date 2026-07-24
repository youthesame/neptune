import { describe, expect, it } from "vitest";
import { useAppStore } from "../../src/app/store";
import { effectiveAtomColor } from "../../src/core/colors";
import { showAllDisorder } from "../../src/core/model";
import {
  buildDisplayStructure,
  buildPreparedStructure,
  defaultPacking,
} from "../../src/core/pipeline";
import { readCif } from "../../src/formats/cif";
import { readPdb } from "../../src/formats/pdb";
import { readXyz } from "../../src/formats/xyz";

const loadAtoms = () => {
  const structure = readXyz(
    "4\nfour atoms\nC 0 0 0\nO 1 0 0\nN 1 1 0\nH 1 1 1\n",
  );
  const prepared = buildPreparedStructure(structure);
  const display = buildDisplayStructure(
    structure,
    prepared,
    defaultPacking(structure),
  );
  useAppStore.getState().setStructureData(structure, prepared, display);
  return display.atoms.map((atom) => atom.stableId);
};

describe("application store", () => {
  it("toggles multiple ordinary Select-mode picks without replacement", () => {
    const ids = loadAtoms();
    useAppStore.getState().pickAtom(0);
    useAppStore.getState().pickAtom(1);
    expect(useAppStore.getState().selectedAtomIds).toEqual(ids.slice(0, 2));
    useAppStore.getState().pickAtom(0);
    expect(useAppStore.getState().selectedAtomIds).toEqual([ids[1]]);
  });

  it("deduplicates box IDs and toggles each stable ID once", () => {
    const ids = loadAtoms();
    useAppStore.getState().toggleAtomSelections([ids[0], ids[0], ids[1]]);
    expect(useAppStore.getState().selectedAtomIds).toEqual(ids.slice(0, 2));
    useAppStore.getState().toggleAtomSelections([ids[0], ids[0], ids[2]]);
    expect(useAppStore.getState().selectedAtomIds).toEqual([ids[1], ids[2]]);
  });

  it.each([
    ["distance", 2],
    ["angle", 3],
    ["torsion", 4],
  ] as const)("retains ordered %s measurement picking", (tool, count) => {
    const ids = loadAtoms();
    useAppStore.getState().set({ tool, selectedAtomIds: [] });
    for (let index = 0; index < count; index++)
      useAppStore.getState().pickAtom(index);
    const state = useAppStore.getState();
    expect(state.measurements).toHaveLength(1);
    expect(state.measurements[0].type).toBe(tool);
    expect(state.measurements[0].atomIds).toEqual(ids.slice(0, count));
    expect(state.tool).toBe("select");
  });

  it("applies and clears selected style overrides without touching others", () => {
    const ids = loadAtoms();
    useAppStore.getState().set({
      selectedAtomIds: ids.slice(0, 2),
      atomStyleOverrides: { [ids[2]]: "wireframe" },
    });
    useAppStore.getState().applySelectedStyle("stick");
    expect(useAppStore.getState().atomStyleOverrides).toEqual({
      [ids[0]]: "stick",
      [ids[1]]: "stick",
      [ids[2]]: "wireframe",
    });
    useAppStore.getState().clearSelectedStyleOverrides();
    expect(useAppStore.getState().atomStyleOverrides).toEqual({
      [ids[2]]: "wireframe",
    });
  });

  it("keeps color and style reset actions independent", () => {
    const ids = loadAtoms();
    useAppStore.getState().set({
      selectedAtomIds: [ids[0]],
      atomStyleOverrides: { [ids[0]]: "space-filling" },
      atomColorOverrides: { [ids[0]]: "#123456" },
      componentColorOverrides: { component: "#abcdef" },
    });
    useAppStore.getState().resetStyleOverrides();
    expect(useAppStore.getState().atomStyleOverrides).toEqual({});
    expect(useAppStore.getState().atomColorOverrides).toEqual({
      [ids[0]]: "#123456",
    });
    useAppStore.getState().applySelectedStyle("wireframe");
    useAppStore.getState().resetColors();
    expect(useAppStore.getState().atomStyleOverrides).toEqual({
      [ids[0]]: "wireframe",
    });
  });

  it("retains dormant style overrides through packing and disorder regeneration", () => {
    loadAtoms();
    const dormant = "temporarily-absent-stable-id";
    useAppStore.getState().set({
      selectedAtomIds: [dormant],
      atomStyleOverrides: { [dormant]: "atom-only" },
    });
    useAppStore.getState().setPacking(useAppStore.getState().packing!);
    expect(useAppStore.getState().atomStyleOverrides[dormant]).toBe(
      "atom-only",
    );
    expect(useAppStore.getState().selectedAtomIds).toEqual([]);
    useAppStore.getState().setDisorderFilter(showAllDisorder);
    expect(useAppStore.getState().atomStyleOverrides[dormant]).toBe(
      "atom-only",
    );
  });

  it("retains dormant atom and component colors through disorder filtering", () => {
    const structure = readCif(`data_disorder_colors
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
_atom_site_disorder_assembly
_atom_site_disorder_group
C1 C .1 .1 .1 A 1
C2 C .3 .1 .1 A 2
`);
    const prepared = buildPreparedStructure(structure);
    const display = buildDisplayStructure(
      structure,
      prepared,
      defaultPacking(structure),
    );
    useAppStore.getState().setStructureData(structure, prepared, display);
    const hiddenAtom = display.atoms.find(
      (atom) => atom.disorderGroup === "2",
    )!;
    useAppStore.getState().set({
      atomColorOverrides: { [hiddenAtom.stableId]: "#123456" },
      componentColorOverrides: {
        [hiddenAtom.componentInstanceId]: "#abcdef",
      },
    });

    useAppStore.getState().setDisorderFilter({
      showCommon: true,
      visibleGroupsByAssembly: { A: ["1"] },
    });
    expect(useAppStore.getState().atomColorOverrides).toEqual({
      [hiddenAtom.stableId]: "#123456",
    });
    expect(useAppStore.getState().componentColorOverrides).toEqual({
      [hiddenAtom.componentInstanceId]: "#abcdef",
    });

    useAppStore.getState().setDisorderFilter(showAllDisorder);
    expect(
      useAppStore
        .getState()
        .display!.atoms.some((atom) => atom.stableId === hiddenAtom.stableId),
    ).toBe(true);
    expect(useAppStore.getState().atomColorOverrides[hiddenAtom.stableId]).toBe(
      "#123456",
    );
    expect(
      useAppStore.getState().componentColorOverrides[
        hiddenAtom.componentInstanceId
      ],
    ).toBe("#abcdef");
  });

  it("keeps component colors attached to stable site-derived IDs", () => {
    const structure = readCif(`data_stable_component_colors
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
_atom_site_disorder_assembly
_atom_site_disorder_group
C1 C .1 .1 .1 A 1
C2 C .5 .1 .1 A 2
`);
    const prepared = buildPreparedStructure(structure);
    const packing = {
      scope: "packing" as const,
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    };
    const display = buildDisplayStructure(structure, prepared, packing);
    useAppStore.getState().setStructureData(structure, prepared, display);
    const first = display.atoms.find(
      (atom) => atom.disorderGroup === "1" && atom.componentReplica[0] === 0,
    )!;
    const second = display.atoms.find(
      (atom) => atom.disorderGroup === "2" && atom.componentReplica[0] === 0,
    )!;
    const secondReplica = display.atoms.find(
      (atom) => atom.disorderGroup === "2" && atom.componentReplica[0] === 1,
    )!;
    expect(first.componentTemplateId).not.toBe(second.componentTemplateId);
    useAppStore.getState().set({
      componentColorOverrides: {
        [first.componentInstanceId]: "#aa0000",
        [second.componentInstanceId]: "#0000aa",
        [secondReplica.componentInstanceId]: "#0000aa",
      },
    });

    useAppStore.getState().setDisorderFilter({
      showCommon: false,
      visibleGroupsByAssembly: { A: ["2"] },
    });
    const filtered = useAppStore.getState();
    expect(
      filtered.display!.atoms.map((atom) => atom.componentInstanceId),
    ).toEqual([second.componentInstanceId, secondReplica.componentInstanceId]);
    expect(
      filtered.display!.atoms.map((atom) =>
        effectiveAtomColor(
          atom,
          filtered.atomColorOverrides,
          filtered.componentColorOverrides,
        ),
      ),
    ).toEqual(["#0000aa", "#0000aa"]);

    useAppStore.getState().setDisorderFilter(showAllDisorder);
    const restored = useAppStore.getState();
    expect(
      restored.display!.atoms.find((atom) => atom.stableId === first.stableId)!
        .componentInstanceId,
    ).toBe(first.componentInstanceId);
    expect(
      effectiveAtomColor(
        restored.display!.atoms.find(
          (atom) => atom.stableId === first.stableId,
        )!,
        restored.atomColorOverrides,
        restored.componentColorOverrides,
      ),
    ).toBe("#aa0000");
    for (const stableId of [second.stableId, secondReplica.stableId]) {
      const atom = restored.display!.atoms.find(
        (candidate) => candidate.stableId === stableId,
      )!;
      expect(atom.componentInstanceId).toBe(
        stableId === second.stableId
          ? second.componentInstanceId
          : secondReplica.componentInstanceId,
      );
      expect(
        effectiveAtomColor(
          atom,
          restored.atomColorOverrides,
          restored.componentColorOverrides,
        ),
      ).toBe("#0000aa");
    }
  });

  it("restores dormant replica colors after packing is expanded again", () => {
    const structure = readPdb(
      "CRYST1   10.000   10.000   10.000  90.00  90.00  90.00 P 1           1\n" +
        "HETATM    1  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O\n" +
        "HETATM    2  H1  HOH A   1       0.957   0.000   0.000  1.00  0.00           H\n" +
        "CONECT    1    2\nEND\n",
    );
    const prepared = buildPreparedStructure(structure);
    const expanded = {
      scope: "packing" as const,
      a: { min: 0, max: 1 },
      b: { min: 0, max: 0 },
      c: { min: 0, max: 0 },
    };
    const display = buildDisplayStructure(structure, prepared, expanded);
    useAppStore.getState().setStructureData(structure, prepared, display);
    const replicaAtom = display.atoms.find(
      (atom) => atom.componentReplica[0] === 1,
    )!;
    useAppStore.getState().set({
      atomColorOverrides: { [replicaAtom.stableId]: "#123456" },
      componentColorOverrides: {
        [replicaAtom.componentInstanceId]: "#abcdef",
      },
    });

    useAppStore.getState().setPacking({
      ...expanded,
      a: { min: 0, max: 0 },
    });
    expect(
      useAppStore.getState().atomColorOverrides[replicaAtom.stableId],
    ).toBe("#123456");
    expect(
      useAppStore.getState().componentColorOverrides[
        replicaAtom.componentInstanceId
      ],
    ).toBe("#abcdef");

    useAppStore.getState().setPacking(expanded);
    expect(
      useAppStore
        .getState()
        .display!.atoms.some((atom) => atom.stableId === replicaAtom.stableId),
    ).toBe(true);
    expect(
      useAppStore
        .getState()
        .display!.atoms.filter(
          (atom) =>
            atom.componentInstanceId === replicaAtom.componentInstanceId,
        ),
    ).toHaveLength(2);
  });

  it("resets style overrides when another structure is loaded", () => {
    const ids = loadAtoms();
    useAppStore.getState().set({
      atomStyleOverrides: { [ids[0]]: "space-filling" },
      atomColorOverrides: { [ids[0]]: "#123456" },
      componentColorOverrides: { component: "#abcdef" },
    });
    loadAtoms();
    expect(useAppStore.getState().atomStyleOverrides).toEqual({});
    expect(useAppStore.getState().atomColorOverrides).toEqual({});
    expect(useAppStore.getState().componentColorOverrides).toEqual({});
  });

  it("clears measurements and prunes picks hidden by a disorder filter", () => {
    const structure = readCif(`data_disorder_measurement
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
_atom_site_disorder_assembly
_atom_site_disorder_group
C1 C .1 .1 .1 A 1
C2 C .3 .1 .1 A 2
`);
    const prepared = buildPreparedStructure(structure);
    const display = buildDisplayStructure(
      structure,
      prepared,
      defaultPacking(structure),
    );
    useAppStore.getState().setStructureData(structure, prepared, display);
    useAppStore.getState().set({ tool: "distance" });
    useAppStore.getState().pickAtom(0);
    useAppStore.getState().pickAtom(1);
    const retainedId = display.atoms[0].stableId;
    expect(useAppStore.getState().measurements).toHaveLength(1);

    useAppStore.getState().setDisorderFilter({
      showCommon: true,
      visibleGroupsByAssembly: { A: ["1"] },
    });

    expect(useAppStore.getState().measurements).toEqual([]);
    expect(useAppStore.getState().selectedAtomIds).toEqual([retainedId]);
  });

  it("does not let a completed contact request clear newer file loading", () => {
    useAppStore.getState().set({ loading: "Finding contacts" });
    useAppStore.getState().set({ loading: "Reading replacement.cif" });
    useAppStore.getState().clearLoading("Finding contacts");
    expect(useAppStore.getState().loading).toBe("Reading replacement.cif");
    useAppStore.getState().clearLoading("Reading replacement.cif");
    expect(useAppStore.getState().loading).toBeUndefined();
  });

  it("reports invalid packing and clears stale measurements after regeneration", () => {
    const ids = loadAtoms();
    useAppStore.getState().set({
      measurements: [{ id: "old", type: "distance", atomIds: ids, value: 1 }],
    });
    const packing = useAppStore.getState().packing!;
    useAppStore.getState().setPacking({
      ...packing,
      a: { min: 1, max: 0 },
    });
    expect(useAppStore.getState().error).toMatch(/minimum ≤ maximum/);
    expect(useAppStore.getState().measurements).toHaveLength(1);
    useAppStore.getState().setPacking({
      ...packing,
      a: { min: 0, max: 1 },
    });
    expect(useAppStore.getState().error).toBeUndefined();
    expect(useAppStore.getState().measurements).toHaveLength(0);
  });
});
