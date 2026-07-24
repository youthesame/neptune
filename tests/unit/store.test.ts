import { describe, expect, it } from "vitest";
import { useAppStore } from "../../src/app/store";
import { showAllDisorder } from "../../src/core/model";
import {
  buildDisplayStructure,
  buildPreparedStructure,
  defaultPacking,
} from "../../src/core/pipeline";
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

  it("resets style overrides when another structure is loaded", () => {
    const ids = loadAtoms();
    useAppStore.getState().set({
      atomStyleOverrides: { [ids[0]]: "space-filling" },
    });
    loadAtoms();
    expect(useAppStore.getState().atomStyleOverrides).toEqual({});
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
