import { create } from "zustand";
import {
  assignSelectedAtomColor,
  assignSelectedComponentColor,
  clearSelectedColors,
  emptyColorOverrides,
  pruneColorOverrides,
} from "../core/colors";
import type {
  AtomColorOverrides,
  AtomDisplayStyle,
  AtomStyleOverrides,
  ComponentColorOverrides,
  ContactResult,
  CrystalStructure,
  DisorderFilter,
  DisplayStructure,
  PackingSettings,
  PreparedStructure,
} from "../core/model";
import { showAllDisorder } from "../core/model";
import { angle, distance, torsion } from "../core/math";
import { buildDisplayStructure } from "../core/pipeline";
import type { CrystallographicAxis } from "../core/camera";

export type Tool = "select" | "distance" | "angle" | "torsion";
export interface Measurement {
  readonly id: string;
  readonly type: "distance" | "angle" | "torsion";
  readonly atomIds: readonly string[];
  readonly value: number;
}
interface CameraAction {
  readonly type: "fit" | "reset" | "center" | "orient";
  readonly atomId?: string;
  readonly axis?: CrystallographicAxis;
  readonly nonce: number;
}
interface State {
  structure?: CrystalStructure;
  prepared?: PreparedStructure;
  display?: DisplayStructure;
  packing?: PackingSettings;
  disorderFilter: DisorderFilter;
  preset: AtomDisplayStyle;
  projection: "perspective" | "orthographic";
  showHydrogen: boolean;
  showCell: boolean;
  showAxes: boolean;
  showLabels: boolean;
  showContacts: boolean;
  selectedAtomIds: string[];
  atomStyleOverrides: AtomStyleOverrides;
  atomColorOverrides: AtomColorOverrides;
  componentColorOverrides: ComponentColorOverrides;
  tool: Tool;
  measurements: Measurement[];
  contacts: ContactResult[];
  loading?: string;
  error?: string;
  rightTab: "display" | "packing" | "analyze" | "compare";
  selectionEditing: boolean;
  inspectorOpen: boolean;
  structureInfoOpen: boolean;
  theme: "dark" | "light";
  cameraAction?: CameraAction;
  setStructureData: (
    structure: CrystalStructure,
    prepared: PreparedStructure,
    display: DisplayStructure,
  ) => void;
  setPacking: (packing: PackingSettings) => void;
  setDisorderFilter: (filter: DisorderFilter) => void;
  set: (patch: Partial<State>) => void;
  toggleAtomSelection: (stableId: string) => void;
  toggleAtomSelections: (stableIds: readonly string[]) => void;
  pickAtom: (instanceId: number) => void;
  clearSelection: () => void;
  applySelectedStyle: (style: AtomDisplayStyle) => void;
  clearSelectedStyleOverrides: () => void;
  resetStyleOverrides: () => void;
  applySelectedAtomColor: (color: string) => void;
  applySelectedComponentColor: (color: string) => void;
  clearSelectedColors: () => void;
  resetColors: () => void;
  requestCamera: (
    type: CameraAction["type"],
    value?: string | CrystallographicAxis,
  ) => void;
}

const rebuild = (
  structure: CrystalStructure,
  prepared: PreparedStructure,
  packing: PackingSettings,
  disorderFilter: DisorderFilter,
) => buildDisplayStructure(structure, prepared, packing, disorderFilter);

export const useAppStore = create<State>((set, get) => ({
  disorderFilter: showAllDisorder,
  preset: "ball-and-stick",
  projection: "perspective",
  showHydrogen: true,
  showCell: true,
  showAxes: true,
  showLabels: false,
  showContacts: true,
  selectedAtomIds: [],
  atomStyleOverrides: {},
  atomColorOverrides: emptyColorOverrides.atomColorOverrides,
  componentColorOverrides: emptyColorOverrides.componentColorOverrides,
  tool: "select",
  measurements: [],
  contacts: [],
  rightTab: "display",
  selectionEditing: false,
  inspectorOpen: false,
  structureInfoOpen: false,
  theme: "dark",
  setStructureData: (structure, prepared, display) => {
    const packing = display.packing;
    set({
      structure,
      prepared,
      packing,
      disorderFilter: showAllDisorder,
      display,
      selectedAtomIds: [],
      atomStyleOverrides: {},
      atomColorOverrides: {},
      componentColorOverrides: {},
      measurements: [],
      contacts: [],
      error: undefined,
      structureInfoOpen: false,
      selectionEditing: false,
      cameraAction: { type: "fit", nonce: Date.now() },
    });
  },
  setPacking: (packing) => {
    const { structure, prepared, disorderFilter } = get();
    if (!structure || !prepared) return;
    try {
      const display = rebuild(structure, prepared, packing, disorderFilter);
      const colors = pruneColorOverrides(get(), display.atoms);
      const liveIds = new Set(display.atoms.map((atom) => atom.stableId));
      set({
        packing,
        display,
        selectedAtomIds: get().selectedAtomIds.filter((id) => liveIds.has(id)),
        atomColorOverrides: colors.atomColorOverrides,
        componentColorOverrides: colors.componentColorOverrides,
        measurements: [],
        contacts: [],
        error: undefined,
        cameraAction: { type: "fit", nonce: Date.now() },
      });
    } catch (error) {
      set({ error: (error as Error).message });
    }
  },
  setDisorderFilter: (disorderFilter) => {
    const { structure, prepared, packing } = get();
    if (!structure || !prepared || !packing) return;
    try {
      const display = rebuild(structure, prepared, packing, disorderFilter);
      const liveIds = new Set(display.atoms.map((atom) => atom.stableId));
      const colors = pruneColorOverrides(get(), display.atoms);
      set({
        disorderFilter,
        display,
        selectedAtomIds: get().selectedAtomIds.filter((id) => liveIds.has(id)),
        atomColorOverrides: colors.atomColorOverrides,
        componentColorOverrides: colors.componentColorOverrides,
        contacts: [],
        error: undefined,
      });
    } catch (error) {
      set({ error: (error as Error).message });
    }
  },
  set: (patch) => set(patch),
  toggleAtomSelection: (stableId) =>
    set((state) => ({
      selectedAtomIds: state.selectedAtomIds.includes(stableId)
        ? state.selectedAtomIds.filter((id) => id !== stableId)
        : [...state.selectedAtomIds, stableId],
    })),
  toggleAtomSelections: (stableIds) =>
    set((state) => {
      const selected = new Set(state.selectedAtomIds);
      for (const stableId of new Set(stableIds)) {
        if (selected.has(stableId)) selected.delete(stableId);
        else selected.add(stableId);
      }
      return { selectedAtomIds: [...selected] };
    }),
  pickAtom: (instanceId) => {
    const state = get();
    const atom = state.display?.atoms[instanceId];
    if (!atom) return;
    if (state.tool === "select") {
      state.toggleAtomSelection(atom.stableId);
      return;
    }
    const required = { distance: 2, angle: 3, torsion: 4 }[state.tool];
    const picks = [...state.selectedAtomIds, atom.stableId].slice(-required);
    set({ selectedAtomIds: picks });
    if (picks.length !== required || !state.display) return;
    const byId = new Map(
      state.display.atoms.map((item) => [item.stableId, item]),
    );
    const points = picks.map((id) => byId.get(id)!.cartesian);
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
      selectedAtomIds: picks,
    });
  },
  clearSelection: () => set({ selectedAtomIds: [], selectionEditing: false }),
  applySelectedStyle: (style) =>
    set((state) => {
      const atomStyleOverrides = { ...state.atomStyleOverrides };
      for (const stableId of state.selectedAtomIds)
        atomStyleOverrides[stableId] = style;
      return { atomStyleOverrides };
    }),
  clearSelectedStyleOverrides: () =>
    set((state) => {
      const atomStyleOverrides = { ...state.atomStyleOverrides };
      for (const stableId of state.selectedAtomIds)
        delete atomStyleOverrides[stableId];
      return { atomStyleOverrides };
    }),
  resetStyleOverrides: () => set({ atomStyleOverrides: {} }),
  applySelectedAtomColor: (color) =>
    set((state) => ({
      atomColorOverrides: assignSelectedAtomColor(
        state.atomColorOverrides,
        state.selectedAtomIds,
        color,
      ),
    })),
  applySelectedComponentColor: (color) => {
    const state = get();
    if (!state.display) return;
    set({
      componentColorOverrides: assignSelectedComponentColor(
        state.componentColorOverrides,
        state.display.atoms,
        state.selectedAtomIds,
        color,
      ),
    });
  },
  clearSelectedColors: () => {
    const state = get();
    if (!state.display) return;
    set(clearSelectedColors(state, state.display.atoms, state.selectedAtomIds));
  },
  resetColors: () =>
    set({ atomColorOverrides: {}, componentColorOverrides: {} }),
  requestCamera: (type, value) =>
    set({
      cameraAction: {
        type,
        atomId: type === "center" ? value : undefined,
        axis: type === "orient" ? (value as CrystallographicAxis) : undefined,
        nonce: Date.now(),
      },
    }),
}));
