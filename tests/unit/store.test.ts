import { describe, expect, it } from "vitest";
import { useAppStore } from "../../src/app/store";
import {
  buildDisplayStructure,
  buildPreparedStructure,
  defaultPacking,
} from "../../src/core/pipeline";
import { readXyz } from "../../src/formats/xyz";

const loadPair = () => {
  const structure = readXyz("2\npair\nC 0 0 0\nO 1 0 0\n");
  const prepared = buildPreparedStructure(structure);
  const display = buildDisplayStructure(
    structure,
    prepared,
    defaultPacking(structure),
  );
  useAppStore.getState().setStructureData(structure, prepared, display);
};

describe("application store", () => {
  it("completes measurements through the shared atom-picking action", () => {
    const store = useAppStore.getState();
    loadPair();
    store.set({ tool: "distance", selectedAtomIds: [] });
    useAppStore.getState().pickAtom(0, false);
    useAppStore.getState().pickAtom(1, false);
    const state = useAppStore.getState();
    expect(state.measurements).toHaveLength(1);
    expect(state.measurements[0].value).toBeCloseTo(1);
    expect(state.tool).toBe("select");
    expect(state.measurements[0].atomIds).toEqual(
      state.display!.atoms.map((atom) => atom.stableId),
    );
  });

  it("reports invalid packing and clears stale measurements after regeneration", () => {
    const store = useAppStore.getState();
    loadPair();
    const ids = useAppStore
      .getState()
      .display!.atoms.map((atom) => atom.stableId);
    store.set({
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
