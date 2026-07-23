import { create } from "zustand";
import type {
  ContactResult,
  CrystalStructure,
  DisplayStructure,
  PackingSettings,
} from "../core/model";
import { angle, distance, torsion } from "../core/math";
import { buildDisplayStructure, defaultPacking } from "../core/pipeline";
export type DisplayPreset =
  "ball-and-stick" | "stick" | "space-filling" | "wireframe" | "atom-only";
export type Tool = "select" | "distance" | "angle" | "torsion";
export interface Measurement {
  readonly id: string;
  readonly type: "distance" | "angle" | "torsion";
  readonly atomIds: readonly number[];
  readonly value: number;
}
interface State {
  structure?: CrystalStructure;
  display?: DisplayStructure;
  packing?: PackingSettings;
  preset: DisplayPreset;
  projection: "perspective" | "orthographic";
  showHydrogen: boolean;
  showCell: boolean;
  showAxes: boolean;
  showLabels: boolean;
  showContacts: boolean;
  selected: number[];
  tool: Tool;
  measurements: Measurement[];
  contacts: ContactResult[];
  loading?: string;
  error?: string;
  rightTab: "display" | "packing" | "analyze" | "selection";
  theme: "dark" | "light";
  cameraAction?: {
    type: "fit" | "reset" | "center";
    atomId?: number;
    nonce: number;
  };
  setStructure: (s: CrystalStructure) => void;
  setPacking: (p: PackingSettings) => void;
  set: (p: Partial<State>) => void;
  select: (id: number, toggle: boolean) => void;
  pickAtom: (id: number, toggle: boolean) => void;
  clearSelection: () => void;
  requestCamera: (type: "fit" | "reset" | "center", atomId?: number) => void;
}
export const useAppStore = create<State>((set, get) => ({
  preset: "ball-and-stick",
  projection: "perspective",
  showHydrogen: true,
  showCell: true,
  showAxes: true,
  showLabels: false,
  showContacts: true,
  selected: [],
  tool: "select",
  measurements: [],
  contacts: [],
  rightTab: "display",
  theme: "dark",
  setStructure: (structure) => {
    const packing = defaultPacking(structure);
    set({
      structure,
      packing,
      display: buildDisplayStructure(structure, packing),
      selected: [],
      measurements: [],
      contacts: [],
      error: undefined,
      cameraAction: { type: "fit", nonce: Date.now() },
    });
  },
  setPacking: (packing) => {
    const structure = get().structure;
    if (!structure) return;
    try {
      const display = buildDisplayStructure(structure, packing);
      set({
        packing,
        display,
        selected: [],
        measurements: [],
        contacts: [],
        error: undefined,
        cameraAction: { type: "fit", nonce: Date.now() },
      });
    } catch (error) {
      set({ error: (error as Error).message });
    }
  },
  set: (p) => set(p),
  select: (id, toggle) =>
    set((s) => ({
      selected: toggle
        ? s.selected.includes(id)
          ? s.selected.filter((x) => x !== id)
          : [...s.selected, id]
        : [id],
    })),
  pickAtom: (id, toggle) => {
    const state = get();
    if (state.tool === "select") {
      state.select(id, toggle);
      return;
    }
    const required = { distance: 2, angle: 3, torsion: 4 }[state.tool];
    const picks = [...state.selected, id].slice(-required);
    set({ selected: picks });
    if (picks.length !== required || !state.display) return;
    const points = picks.map(
      (atomId) => state.display!.atoms[atomId].cartesian,
    );
    const result =
      state.tool === "distance"
        ? distance(points[0], points[1])
        : state.tool === "angle"
          ? angle(points[0], points[1], points[2])
          : torsion(points[0], points[1], points[2], points[3]);
    if (!result.valid) return;
    set({
      measurements: [
        ...state.measurements,
        {
          id: crypto.randomUUID(),
          type: state.tool,
          atomIds: picks,
          value: result.value,
        },
      ],
      tool: "select",
      selected: picks,
    });
  },
  clearSelection: () => set({ selected: [] }),
  requestCamera: (type, atomId) =>
    set({ cameraAction: { type, atomId, nonce: Date.now() } }),
}));
