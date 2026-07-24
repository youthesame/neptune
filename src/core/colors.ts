import { getElement } from "./elements";
import type {
  AtomColorOverrides,
  ColorOverrideState,
  ComponentColorOverrides,
  DisplayAtom,
} from "./model";

export const emptyColorOverrides: ColorOverrideState = {
  atomColorOverrides: {},
  componentColorOverrides: {},
};

export function effectiveAtomColor(
  atom: DisplayAtom,
  atomOverrides: AtomColorOverrides,
  componentOverrides: ComponentColorOverrides,
): string {
  return (
    atomOverrides[atom.stableId] ??
    componentOverrides[atom.componentInstanceId] ??
    getElement(atom.element).color
  );
}

export function assignSelectedAtomColor(
  overrides: AtomColorOverrides,
  stableIds: readonly string[],
  color: string,
): AtomColorOverrides {
  const next = { ...overrides };
  for (const stableId of stableIds) next[stableId] = color;
  return next;
}

export function assignSelectedComponentColor(
  overrides: ComponentColorOverrides,
  atoms: readonly DisplayAtom[],
  selectedStableIds: readonly string[],
  color: string,
): ComponentColorOverrides {
  const selected = new Set(selectedStableIds);
  const next = { ...overrides };
  for (const atom of atoms)
    if (selected.has(atom.stableId)) next[atom.componentInstanceId] = color;
  return next;
}

export function clearSelectedColors(
  state: ColorOverrideState,
  atoms: readonly DisplayAtom[],
  selectedStableIds: readonly string[],
): ColorOverrideState {
  const selected = new Set(selectedStableIds);
  const components = new Set(
    atoms
      .filter((atom) => selected.has(atom.stableId))
      .map((atom) => atom.componentInstanceId),
  );
  return {
    atomColorOverrides: Object.fromEntries(
      Object.entries(state.atomColorOverrides).filter(
        ([id]) => !selected.has(id),
      ),
    ),
    componentColorOverrides: Object.fromEntries(
      Object.entries(state.componentColorOverrides).filter(
        ([id]) => !components.has(id),
      ),
    ),
  };
}

export function pruneColorOverrides(
  state: ColorOverrideState,
  atoms: readonly DisplayAtom[],
): ColorOverrideState {
  const atomIds = new Set(atoms.map((atom) => atom.stableId));
  const componentIds = new Set(atoms.map((atom) => atom.componentInstanceId));
  return {
    atomColorOverrides: Object.fromEntries(
      Object.entries(state.atomColorOverrides).filter(([id]) =>
        atomIds.has(id),
      ),
    ),
    componentColorOverrides: Object.fromEntries(
      Object.entries(state.componentColorOverrides).filter(([id]) =>
        componentIds.has(id),
      ),
    ),
  };
}
