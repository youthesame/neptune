import { getElement } from "./elements";
import { MAX_DISPLAY_BONDS, MAX_SOURCE_BONDS } from "./limits";
import { add, matVec, norm, periodicDistance, sub } from "./math";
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
import {
  classifyPeriodicComponents,
  preparePeriodicStructure,
} from "./periodic";
import {
  isIdentityOperation,
  resolveSymmetryOperation,
  wrapFractional,
} from "./symmetry";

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
const MAX_DISPLAY_ATOMS = 500_000;
const ZERO: Int3 = [0, 0, 0];

function packingCellCount(
  structure: CrystalStructure,
  packing: PackingSettings,
): number {
  if (!structure.cell || packing.scope !== "packing") return 1;
  return (
    (packing.a.max - packing.a.min + 1) *
    (packing.b.max - packing.b.min + 1) *
    (packing.c.max - packing.c.min + 1)
  );
}

export function estimateDisplayBondCount(
  bondCount: number,
  replicaCount: number,
): number {
  const estimate = bondCount * replicaCount;
  if (!Number.isSafeInteger(estimate)) return Number.POSITIVE_INFINITY;
  return estimate;
}

function assertDisplayBondEstimate(bondCount: number, replicaCount: number) {
  if (estimateDisplayBondCount(bondCount, replicaCount) > MAX_DISPLAY_BONDS)
    throw new Error(
      `Packing would exceed the ${MAX_DISPLAY_BONDS.toLocaleString()} display-bond safety limit`,
    );
}

function pushDisplayBond(bonds: DisplayBond[], bond: DisplayBond) {
  if (bonds.length >= MAX_DISPLAY_BONDS)
    throw new Error(
      `Packing exceeds the ${MAX_DISPLAY_BONDS.toLocaleString()} display-bond safety limit`,
    );
  bonds.push(bond);
}
const intAdd = (a: Int3, b: Int3): Int3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const intSub = (a: Int3, b: Int3): Int3 => [
  a[0] - b[0] || 0,
  a[1] - b[1] || 0,
  a[2] - b[2] || 0,
];
const intNeg = (a: Int3): Int3 => [-a[0] || 0, -a[1] || 0, -a[2] || 0];

export function inferSourceBonds(structure: CrystalStructure): SourceBond[] {
  if (structure.explicitBonds.length > MAX_SOURCE_BONDS)
    throw new Error(
      `Structure exceeds the ${MAX_SOURCE_BONDS.toLocaleString()} source-bond safety limit`,
    );
  const pairChecks =
    (structure.atoms.length * (structure.atoms.length - 1)) / 2;
  if (pairChecks > MAX_BOND_PAIR_CHECKS)
    throw new Error(
      `Automatic bond inference exceeds the ${MAX_BOND_PAIR_CHECKS.toLocaleString()} pair safety limit`,
    );
  const atomsById = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const periodicBetween = (
    atomA: (typeof structure.atoms)[number],
    atomB: (typeof structure.atoms)[number],
  ) =>
    structure.cell
      ? periodicDistance(
          atomA.fractional ??
            matVec(structure.cell.cartesianToFractional, atomA.cartesian),
          atomB.fractional ??
            matVec(structure.cell.cartesianToFractional, atomB.cartesian),
          structure.cell,
        )
      : undefined;
  const result = structure.explicitBonds.map((bond) => {
    if (
      structure.sourceFormat !== "pdb" ||
      !structure.cell ||
      bond.periodicShift
    )
      return bond;
    const atomA = atomsById.get(bond.atomA);
    const atomB = atomsById.get(bond.atomB);
    if (!atomA || !atomB) return bond;
    return {
      ...bond,
      periodicShift: intNeg(periodicBetween(atomA, atomB)!.latticeShift),
    };
  });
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
      const periodic = periodicBetween(atomA, atomB);
      const distance =
        periodic?.distance ?? norm(sub(atomA.cartesian, atomB.cartesian));
      if (
        distance >= 0.4 &&
        distance <=
          1.2 *
            (getElement(atomA.element).covalent +
              getElement(atomB.element).covalent)
      ) {
        if (result.length >= MAX_SOURCE_BONDS)
          throw new Error(
            `Automatic bond inference exceeds the ${MAX_SOURCE_BONDS.toLocaleString()} source-bond safety limit`,
          );
        seen.add(key);
        result.push({
          id: result.length,
          atomA: atomA.id,
          atomB: atomB.id,
          source: structure.sourceFormat === "pdb" ? "pdb" : "cif",
          periodicShift: periodic ? intNeg(periodic.latticeShift) : undefined,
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
  const replicaCount = packingCellCount(structure, packing);
  assertDisplayBondEstimate(structure.explicitBonds.length, replicaCount);
  const sourceBonds = inferSourceBonds(structure);
  assertDisplayBondEstimate(sourceBonds.length, replicaCount);
  const identityOperation = resolveSymmetryOperation(
    structure.symmetryOperations,
  );
  const identityOperationId = identityOperation?.id ?? 0;
  const parent = structure.atoms.map((_, index) => index);
  const find = (value: number): number =>
    parent[value] === value ? value : (parent[value] = find(parent[value]));
  for (const bond of sourceBonds) {
    const a = find(bond.atomA);
    const b = find(bond.atomB);
    if (a !== b) parent[b] = a;
  }
  const componentIds = new Map<number, number>();
  for (const atom of structure.atoms) {
    const root = find(atom.id);
    if (!componentIds.has(root)) componentIds.set(root, componentIds.size);
  }
  const classifyPdbComponents =
    structure.sourceFormat === "pdb" && !!structure.cell;
  const pdbComponentByAtom = new Map<
    number,
    {
      templateId: number;
      kind: "finite-molecule" | "periodic-network";
      networkRank: 0 | 1 | 2 | 3;
      unwrapOffset: Int3;
    }
  >();
  if (classifyPdbComponents) {
    const sites = structure.atoms.map((atom) => ({
      id: atom.id,
      sourceAtomId: atom.id,
      representativeSymmetryOperationId: identityOperationId,
      symmetryOperationAliases: [identityOperationId],
      wrappedFractional: wrapFractional(
        atom.fractional ??
          matVec(structure.cell!.cartesianToFractional, atom.cartesian),
      ),
      occupancy: atom.occupancy,
      disorderAssembly: atom.disorderAssembly,
      disorderGroup: atom.disorderGroup,
    }));
    const components = classifyPeriodicComponents(
      structure,
      sites,
      sourceBonds.map((bond) => ({
        id: bond.id,
        siteA: bond.atomA,
        siteB: bond.atomB,
        shiftAToB: bond.periodicShift ?? ZERO,
        source: "inferred" as const,
        order: bond.order,
      })),
    );
    for (const component of components)
      for (const site of component.sites)
        pdbComponentByAtom.set(site.siteId, {
          templateId: component.templateId,
          kind: component.kind,
          networkRank: component.networkRank,
          unwrapOffset:
            component.kind === "finite-molecule" ? site.unwrapOffset : ZERO,
        });
  }
  const cells: Int3[] = [];
  const ranges =
    structure.cell && packing.scope === "packing"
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

  const atoms: DisplayAtom[] = [];
  const instanceBySourceReplica = new Map<string, DisplayAtom>();
  for (const replica of cells) {
    for (const atom of structure.atoms) {
      if (
        !visibleByDisorder(
          atom.disorderAssembly,
          atom.disorderGroup,
          disorderFilter,
        )
      )
        continue;
      const pdbComponent = pdbComponentByAtom.get(atom.id);
      const componentTemplateId =
        pdbComponent?.templateId ?? componentIds.get(find(atom.id))!;
      const replicaKey = replica.join(",");
      const unwrapOffset = pdbComponent?.unwrapOffset ?? ZERO;
      const positionOffset = intAdd(replica, unwrapOffset);
      const translation = structure.cell
        ? matVec(structure.cell.fractionalToCartesian, positionOffset)
        : ZERO;
      const displayAtom: DisplayAtom = {
        instanceId: atoms.length,
        stableId: `${structure.id}/${atom.id}@${replicaKey}`,
        key: {
          sourceAtomId: atom.id,
          symmetryOperationId: identityOperationId,
          cellOffset: replica,
        },
        sourceAtomId: atom.id,
        componentId: componentTemplateId,
        representativeSymmetryOperationId: identityOperationId,
        symmetryOperationAliases: [identityOperationId],
        wrappedFractional: atom.fractional,
        unwrapOffset,
        componentTemplateId,
        componentReplica: replica,
        componentInstanceId: `${componentTemplateId}@${replicaKey}`,
        componentKind: pdbComponent?.kind ?? "non-periodic",
        componentNetworkRank: pdbComponent?.networkRank,
        element: atom.element,
        label: atom.label,
        fractional: atom.fractional
          ? add(atom.fractional, positionOffset)
          : undefined,
        cartesian: add(atom.cartesian, translation),
        occupancy: atom.occupancy,
        formalCharge: atom.formalCharge,
        disorderAssembly: atom.disorderAssembly,
        disorderGroup: atom.disorderGroup,
      };
      atoms.push(displayAtom);
      instanceBySourceReplica.set(`${atom.id}@${replicaKey}`, displayAtom);
    }
  }
  const explicitBondKeys = new Set(
    structure.explicitBonds.map(
      (bond) => `${bond.id}:${bond.atomA}:${bond.atomB}`,
    ),
  );
  const bonds: DisplayBond[] = [];
  for (const sourceBond of sourceBonds) {
    const isExplicit = explicitBondKeys.has(
      `${sourceBond.id}:${sourceBond.atomA}:${sourceBond.atomB}`,
    );
    const operationA = sourceBond.symmetryA
      ? resolveSymmetryOperation(
          structure.symmetryOperations,
          sourceBond.symmetryA.operationOrdinal,
        )
      : undefined;
    const operationB = sourceBond.symmetryB
      ? resolveSymmetryOperation(
          structure.symmetryOperations,
          sourceBond.symmetryB.operationOrdinal,
        )
      : undefined;
    if (
      isExplicit &&
      ((sourceBond.symmetryA &&
        (!operationA || !isIdentityOperation(operationA))) ||
        (sourceBond.symmetryB &&
          (!operationB || !isIdentityOperation(operationB))))
    )
      continue;
    const shift =
      structure.sourceFormat === "pdb"
        ? (sourceBond.periodicShift ?? ZERO)
        : isExplicit
          ? intSub(
              sourceBond.symmetryB?.cellOffset ?? ZERO,
              sourceBond.symmetryA?.cellOffset ?? ZERO,
            )
          : (sourceBond.periodicShift ?? ZERO);
    const unwrapBond =
      pdbComponentByAtom.get(sourceBond.atomA)?.kind === "finite-molecule";
    for (const replica of cells) {
      const replicaKey = replica.join(",");
      const atomA = instanceBySourceReplica.get(
        `${sourceBond.atomA}@${replicaKey}`,
      );
      const sameComponentB = unwrapBond
        ? instanceBySourceReplica.get(`${sourceBond.atomB}@${replicaKey}`)
        : undefined;
      const targetReplica = intAdd(replica, shift);
      const translatedB = unwrapBond
        ? undefined
        : instanceBySourceReplica.get(
            `${sourceBond.atomB}@${targetReplica.join(",")}`,
          );
      const atomB =
        sameComponentB ??
        translatedB ??
        instanceBySourceReplica.get(`${sourceBond.atomB}@${replicaKey}`);
      if (!atomA || !atomB) continue;
      const effectiveShift = sameComponentB || translatedB ? ZERO : shift;
      pushDisplayBond(bonds, {
        id: bonds.length,
        atomAInstanceId: atomA.instanceId,
        atomBInstanceId: atomB.instanceId,
        source: isExplicit ? "explicit" : "inferred",
        order: sourceBond.order,
        cellOffsetA: ZERO,
        cellOffsetB: effectiveShift,
        periodicShift: effectiveShift,
      });
    }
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
  const replicaCount = packingCellCount(structure, packing);
  assertDisplayBondEstimate(prepared.bonds.length, replicaCount);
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
  const activeSiteIds = new Set(
    prepared.sites
      .filter((site) =>
        visibleByDisorder(
          site.disorderAssembly,
          site.disorderGroup,
          disorderFilter,
        ),
      )
      .map((site) => site.id),
  );
  const components = classifyPeriodicComponents(
    structure,
    prepared.sites,
    prepared.bonds,
    activeSiteIds,
  );
  const componentBySite = new Map<
    number,
    { component: (typeof components)[number]; unwrapOffset: Int3 }
  >();
  for (const component of components)
    for (const site of component.sites)
      componentBySite.set(site.siteId, {
        component,
        unwrapOffset: site.unwrapOffset,
      });
  const atoms: DisplayAtom[] = [];
  const instanceBySiteReplica = new Map<string, DisplayAtom>();
  for (const component of components) {
    for (const replica of cells) {
      const componentInstanceId = `${component.templateId}@${replica.join(",")}`;
      for (const componentSite of component.sites) {
        const site = siteById.get(componentSite.siteId)!;
        const sourceAtom = sourceAtoms.get(site.sourceAtomId)!;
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
          componentNetworkRank: component.networkRank,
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
        pushDisplayBond(bonds, {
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
        pushDisplayBond(bonds, {
          id: bonds.length,
          atomAInstanceId: atomA.instanceId,
          atomBInstanceId: atomB.instanceId,
          source: edge.source,
          order: edge.order,
          cellOffsetA: ZERO,
          cellOffsetB: translatedB ? ZERO : edge.shiftAToB,
          periodicShift: translatedB ? ZERO : edge.shiftAToB,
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
  const suppliedPrepared = "sites" in preparedOrPacking;
  const packing = (
    suppliedPrepared ? packingOrFilter : preparedOrPacking
  ) as PackingSettings;
  const disorderFilter =
    (suppliedPrepared
      ? maybeFilter
      : (packingOrFilter as DisorderFilter | undefined)) ?? showAllDisorder;
  validatePacking(packing);
  if (estimateAtomCount(structure, packing) > MAX_DISPLAY_ATOMS)
    throw new Error(
      `Packing would exceed the ${MAX_DISPLAY_ATOMS.toLocaleString()} atom safety limit`,
    );
  const usePeriodicDisplay =
    packing.scope !== "asymmetric-unit" &&
    !!structure.cell &&
    structure.sourceFormat === "cif";
  const replicaCount = packingCellCount(structure, packing);
  const sourceBondMultiplier = usePeriodicDisplay
    ? structure.symmetryOperations.length * replicaCount
    : replicaCount;
  assertDisplayBondEstimate(
    structure.explicitBonds.length,
    sourceBondMultiplier,
  );
  if (!usePeriodicDisplay)
    return simpleDisplay(structure, packing, disorderFilter);
  const prepared = suppliedPrepared
    ? (preparedOrPacking as PreparedStructure)
    : buildPreparedStructure(structure);
  return periodicDisplay(structure, prepared, packing, disorderFilter);
}
