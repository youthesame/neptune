import { getElement } from "./elements";
import { add, matVec, norm, sub } from "./math";
import type {
  CrystalStructure,
  DisorderFilter,
  DisplayAtom,
  DisplayBond,
  DisplayStructure,
  Int3,
  PackingSettings,
  PreparedStructure,
  SourceBond,
  Vec3,
} from "./model";
import { disorderAssemblyKey, showAllDisorder } from "./model";
import { preparePeriodicStructure } from "./periodic";

export const defaultPacking = (
  structure: CrystalStructure,
): PackingSettings => ({
  scope:
    structure.sourceFormat === "cif" && structure.cell
      ? "unit-cell"
      : "asymmetric-unit",
  a: { min: 0, max: 0 },
  b: { min: 0, max: 0 },
  c: { min: 0, max: 0 },
});
export const estimateAtomCount = (
  structure: CrystalStructure,
  packing: PackingSettings,
): number => {
  const operations =
    packing.scope === "asymmetric-unit"
      ? 1
      : structure.symmetryOperations.length;
  const cells =
    packing.scope === "packing"
      ? (packing.a.max - packing.a.min + 1) *
        (packing.b.max - packing.b.min + 1) *
        (packing.c.max - packing.c.min + 1)
      : 1;
  return structure.atoms.length * operations * cells;
};
const MAX_BOND_PAIR_CHECKS = 10_000_000;
const ZERO: Int3 = [0, 0, 0];

export function inferSourceBonds(structure: CrystalStructure): SourceBond[] {
  const pairChecks =
    (structure.atoms.length * (structure.atoms.length - 1)) / 2;
  if (pairChecks > MAX_BOND_PAIR_CHECKS)
    throw new Error(
      `Automatic bond inference exceeds the ${MAX_BOND_PAIR_CHECKS.toLocaleString()} pair safety limit`,
    );
  const result = [...structure.explicitBonds];
  const seen = new Set(
    result.map((bond) =>
      [bond.atomA, bond.atomB].sort((a, b) => a - b).join("-"),
    ),
  );
  for (let i = 0; i < structure.atoms.length; i++)
    for (let j = i + 1; j < structure.atoms.length; j++) {
      const atomA = structure.atoms[i];
      const atomB = structure.atoms[j];
      if (
        (atomA.element === "H" || atomA.element === "D") &&
        (atomB.element === "H" || atomB.element === "D")
      )
        continue;
      const disorderKeyA = disorderAssemblyKey(
        atomA.disorderAssembly,
        atomA.disorderGroup,
      );
      const disorderKeyB = disorderAssemblyKey(
        atomB.disorderAssembly,
        atomB.disorderGroup,
      );
      if (
        disorderKeyA &&
        disorderKeyA === disorderKeyB &&
        atomA.disorderGroup !== atomB.disorderGroup
      )
        continue;
      const key = `${i}-${j}`;
      if (seen.has(key)) continue;
      const distance = norm(sub(atomA.cartesian, atomB.cartesian));
      if (
        distance >= 0.4 &&
        distance <=
          1.2 *
            (getElement(atomA.element).covalent +
              getElement(atomB.element).covalent)
      ) {
        seen.add(key);
        result.push({
          id: result.length,
          atomA: atomA.id,
          atomB: atomB.id,
          source: structure.sourceFormat === "pdb" ? "pdb" : "cif",
        });
      }
    }
  return result;
}

export const buildPreparedStructure = preparePeriodicStructure;

function validatePacking(packing: PackingSettings) {
  if (
    ![packing.a, packing.b, packing.c].every(
      (range) =>
        Number.isInteger(range.min) &&
        Number.isInteger(range.max) &&
        range.min <= range.max &&
        range.min >= -10 &&
        range.max <= 10,
    )
  )
    throw new Error(
      "Packing ranges must be integers from -10 to 10 with minimum ≤ maximum",
    );
}

function visibleByDisorder(
  assembly: string | undefined,
  group: string | undefined,
  filter: DisorderFilter,
): boolean {
  const key = disorderAssemblyKey(assembly, group);
  if (!key || !group) return filter.showCommon;
  const selected = filter.visibleGroupsByAssembly[key];
  return !selected || selected.includes(group);
}

export function calculateDisplayBounds(atoms: readonly DisplayAtom[]) {
  const min = [0, 0, 0];
  const max = [0, 0, 0];
  for (const atom of atoms) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], atom.cartesian[axis]);
      max[axis] = Math.max(max[axis], atom.cartesian[axis]);
    }
  }
  return { min: min as unknown as Vec3, max: max as unknown as Vec3 };
}

function simpleDisplay(
  structure: CrystalStructure,
  packing: PackingSettings,
  disorderFilter: DisorderFilter,
): DisplayStructure {
  const sourceBonds = inferSourceBonds(structure);
  const parent = structure.atoms.map((_, index) => index);
  const find = (value: number): number =>
    parent[value] === value ? value : (parent[value] = find(parent[value]));
  for (const bond of sourceBonds) {
    const a = find(bond.atomA);
    const b = find(bond.atomB);
    if (a !== b) parent[b] = a;
  }
  const componentIds = new Map<number, number>();
  const atoms: DisplayAtom[] = [];
  for (const atom of structure.atoms) {
    if (
      !visibleByDisorder(
        atom.disorderAssembly,
        atom.disorderGroup,
        disorderFilter,
      )
    )
      continue;
    const root = find(atom.id);
    if (!componentIds.has(root)) componentIds.set(root, componentIds.size);
    const componentTemplateId = componentIds.get(root)!;
    const componentReplica: Int3 = ZERO;
    atoms.push({
      instanceId: atoms.length,
      stableId: `${structure.id}/${atom.id}@0,0,0`,
      key: {
        sourceAtomId: atom.id,
        symmetryOperationId: structure.symmetryOperations[0]?.id ?? 0,
        cellOffset: ZERO,
      },
      sourceAtomId: atom.id,
      componentId: componentTemplateId,
      representativeSymmetryOperationId:
        structure.symmetryOperations[0]?.id ?? 0,
      symmetryOperationAliases: [structure.symmetryOperations[0]?.id ?? 0],
      wrappedFractional: atom.fractional,
      unwrapOffset: ZERO,
      componentTemplateId,
      componentReplica,
      componentInstanceId: `${componentTemplateId}@0,0,0`,
      componentKind: "non-periodic",
      element: atom.element,
      label: atom.label,
      fractional: atom.fractional,
      cartesian: atom.cartesian,
      occupancy: atom.occupancy,
      formalCharge: atom.formalCharge,
      disorderAssembly: atom.disorderAssembly,
      disorderGroup: atom.disorderGroup,
    });
  }
  const bySource = new Map(atoms.map((atom) => [atom.sourceAtomId, atom]));
  const explicit = new Set(structure.explicitBonds);
  const bonds: DisplayBond[] = [];
  for (const sourceBond of sourceBonds) {
    const atomA = bySource.get(sourceBond.atomA);
    const atomB = bySource.get(sourceBond.atomB);
    if (!atomA || !atomB) continue;
    bonds.push({
      id: bonds.length,
      atomAInstanceId: atomA.instanceId,
      atomBInstanceId: atomB.instanceId,
      source: explicit.has(sourceBond) ? "explicit" : "inferred",
      order: sourceBond.order,
      cellOffsetA: ZERO,
      cellOffsetB: ZERO,
      periodicShift: ZERO,
    });
  }
  return {
    sourceStructureId: structure.id,
    cell: structure.cell,
    atoms,
    bonds,
    bounds: calculateDisplayBounds(atoms),
    packing,
    warnings: structure.warnings,
  };
}

function periodicDisplay(
  structure: CrystalStructure,
  prepared: PreparedStructure,
  packing: PackingSettings,
  disorderFilter: DisorderFilter,
): DisplayStructure {
  const cells: Int3[] = [];
  const ranges =
    packing.scope === "packing"
      ? [packing.a, packing.b, packing.c]
      : [
          { min: 0, max: 0 },
          { min: 0, max: 0 },
          { min: 0, max: 0 },
        ];
  for (let a = ranges[0].min; a <= ranges[0].max; a++)
    for (let b = ranges[1].min; b <= ranges[1].max; b++)
      for (let c = ranges[2].min; c <= ranges[2].max; c++)
        cells.push([a, b, c]);

  const sourceAtoms = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const siteById = new Map(prepared.sites.map((site) => [site.id, site]));
  const componentBySite = new Map<
    number,
    { component: (typeof prepared.components)[number]; unwrapOffset: Int3 }
  >();
  for (const component of prepared.components)
    for (const site of component.sites)
      componentBySite.set(site.siteId, {
        component,
        unwrapOffset: site.unwrapOffset,
      });
  const atoms: DisplayAtom[] = [];
  const instanceBySiteReplica = new Map<string, DisplayAtom>();
  for (const component of prepared.components) {
    for (const replica of cells) {
      const componentInstanceId = `${component.templateId}@${replica.join(",")}`;
      for (const componentSite of component.sites) {
        const site = siteById.get(componentSite.siteId)!;
        const sourceAtom = sourceAtoms.get(site.sourceAtomId)!;
        if (
          !visibleByDisorder(
            site.disorderAssembly,
            site.disorderGroup,
            disorderFilter,
          )
        )
          continue;
        const base =
          component.kind === "finite-molecule"
            ? add(
                add(site.wrappedFractional, componentSite.unwrapOffset),
                component.canonicalShift,
              )
            : site.wrappedFractional;
        const fractional = add(base, replica);
        const atom: DisplayAtom = {
          instanceId: atoms.length,
          stableId: `${structure.id}/${site.id}@${replica.join(",")}`,
          periodicSiteId: site.id,
          key: {
            sourceAtomId: site.sourceAtomId,
            symmetryOperationId: site.representativeSymmetryOperationId,
            cellOffset: replica,
          },
          sourceAtomId: site.sourceAtomId,
          componentId: component.templateId,
          representativeSymmetryOperationId:
            site.representativeSymmetryOperationId,
          symmetryOperationAliases: site.symmetryOperationAliases,
          wrappedFractional: site.wrappedFractional,
          unwrapOffset: componentSite.unwrapOffset,
          componentTemplateId: component.templateId,
          componentReplica: replica,
          componentInstanceId,
          componentKind: component.kind,
          element: sourceAtom.element,
          label: sourceAtom.label,
          fractional,
          cartesian: matVec(structure.cell!.fractionalToCartesian, fractional),
          occupancy: site.occupancy,
          formalCharge: sourceAtom.formalCharge,
          disorderAssembly: site.disorderAssembly,
          disorderGroup: site.disorderGroup,
        };
        atoms.push(atom);
        instanceBySiteReplica.set(`${site.id}@${replica.join(",")}`, atom);
      }
    }
  }
  if (atoms.length > 500_000)
    throw new Error("Packing would exceed the 500,000 atom safety limit");

  const bonds: DisplayBond[] = [];
  for (const edge of prepared.bonds) {
    const component = componentBySite.get(edge.siteA)?.component;
    if (!component) continue;
    for (const replica of cells) {
      const atomA = instanceBySiteReplica.get(
        `${edge.siteA}@${replica.join(",")}`,
      );
      if (!atomA) continue;
      if (component.kind === "finite-molecule") {
        const atomB = instanceBySiteReplica.get(
          `${edge.siteB}@${replica.join(",")}`,
        );
        if (!atomB || atomA.componentInstanceId !== atomB.componentInstanceId)
          continue;
        bonds.push({
          id: bonds.length,
          atomAInstanceId: atomA.instanceId,
          atomBInstanceId: atomB.instanceId,
          source: edge.source,
          order: edge.order,
          cellOffsetA: ZERO,
          cellOffsetB: ZERO,
          periodicShift: ZERO,
        });
      } else {
        const targetReplica: Int3 = [
          replica[0] + edge.shiftAToB[0],
          replica[1] + edge.shiftAToB[1],
          replica[2] + edge.shiftAToB[2],
        ];
        const translatedB = instanceBySiteReplica.get(
          `${edge.siteB}@${targetReplica.join(",")}`,
        );
        const atomB =
          translatedB ??
          instanceBySiteReplica.get(`${edge.siteB}@${replica.join(",")}`);
        if (!atomB) continue;
        bonds.push({
          id: bonds.length,
          atomAInstanceId: atomA.instanceId,
          atomBInstanceId: atomB.instanceId,
          source: edge.source,
          order: edge.order,
          cellOffsetA: ZERO,
          cellOffsetB: translatedB ? ZERO : edge.shiftAToB,
          periodicShift: edge.shiftAToB,
        });
      }
    }
  }
  return {
    sourceStructureId: structure.id,
    cell: structure.cell,
    atoms,
    bonds,
    bounds: calculateDisplayBounds(atoms),
    packing,
    warnings: prepared.warnings,
  };
}

export function buildDisplayStructure(
  structure: CrystalStructure,
  packing: PackingSettings,
  disorderFilter?: DisorderFilter,
): DisplayStructure;
export function buildDisplayStructure(
  structure: CrystalStructure,
  prepared: PreparedStructure,
  packing: PackingSettings,
  disorderFilter?: DisorderFilter,
): DisplayStructure;
export function buildDisplayStructure(
  structure: CrystalStructure,
  preparedOrPacking: PreparedStructure | PackingSettings,
  packingOrFilter?: PackingSettings | DisorderFilter,
  maybeFilter: DisorderFilter = showAllDisorder,
): DisplayStructure {
  const prepared =
    "sites" in preparedOrPacking
      ? preparedOrPacking
      : buildPreparedStructure(structure);
  const packing = (
    "sites" in preparedOrPacking ? packingOrFilter : preparedOrPacking
  ) as PackingSettings;
  const disorderFilter =
    ("sites" in preparedOrPacking
      ? maybeFilter
      : (packingOrFilter as DisorderFilter | undefined)) ?? showAllDisorder;
  validatePacking(packing);
  if (estimateAtomCount(structure, packing) > 500_000)
    throw new Error("Packing would exceed the 500,000 atom safety limit");
  if (
    packing.scope === "asymmetric-unit" ||
    !structure.cell ||
    structure.sourceFormat !== "cif"
  )
    return simpleDisplay(structure, packing, disorderFilter);
  return periodicDisplay(structure, prepared, packing, disorderFilter);
}
