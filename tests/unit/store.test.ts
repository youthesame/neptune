import { describe, expect, it } from "vitest";
import { useAppStore } from "../../src/app/store";
import { readXyz } from "../../src/formats/xyz";

describe("application store", () => {
  it("completes measurements through the shared atom-picking action", () => {
    const store = useAppStore.getState();
    store.setStructure(readXyz("2\npair\nC 0 0 0\nO 1 0 0\n"));
    store.set({ tool: "distance", selected: [] });
    useAppStore.getState().pickAtom(0, false);
    useAppStore.getState().pickAtom(1, false);
    const state = useAppStore.getState();
    expect(state.measurements).toHaveLength(1);
    expect(state.measurements[0].value).toBeCloseTo(1);
    expect(state.tool).toBe("select");
  });

  it("reports invalid packing and clears stale measurements after regeneration", () => {
    const store = useAppStore.getState();
    store.setStructure(readXyz("2\npair\nC 0 0 0\nO 1 0 0\n"));
    store.set({
      measurements: [
        { id: "old", type: "distance", atomIds: [0, 1], value: 1 },
      ],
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
