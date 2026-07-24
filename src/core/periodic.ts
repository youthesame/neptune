import { getElement } from "./elements";
import { MAX_DISPLAY_BONDS, MAX_EXPLICIT_BOND_ORBIT_CHECKS } from "./limits";
import {
  add,
  matVec,
  norm,
  periodicDistance,
  POSITION_TOLERANCE_ANGSTROM,
  scale,
  sub,
} from "./math";
import { disorderAssemblyKey } from "./model";
import type {
  CrystalStructure,
  Diagnostic,
  ExpandedSite,
  Int3,
  MolecularComponent,
  PeriodicBond,
  PreparedStructure,
  Vec3,
} from "./model";
import {
  applySymmetry,
  resolveSymmetryOperation,
  wrapFractional,
} from "./symmetry";

const MAX_BOND_PAIR_CHECKS = 10_000_000;
const MAX_BOND_SHIFT_CHECKS = 10_000_000;
const MAX_EXPANDED_SITES = 500_000;
const ZERO: Int3 = [0, 0, 0];
const intAdd = (a: Int3, b: Int3): Int3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const intSub = (a: Int3, b: Int3): Int3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const intNeg = (a: Int3): Int3 => [-a[0] || 0, -a[1] || 0, -a[2] || 0];
const intEqual = (a: Int3, b: Int3) =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const lexInt = (a: Int3, b: Int3) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const edgeKey = (a: number, b: number, shift: Int3): string => {
  const reverse = [b, a, intNeg(shift)] as const;
  const forward = [a, b, shift] as const;
  const useReverse =
    reverse[0] < forward[0] ||
    (reverse[0] === forward[0] &&
      (reverse[1] < forward[1] ||
        (reverse[1] === forward[1] && lexInt(reverse[2], forward[2]) < 0)));
  const selected = useReverse ? reverse : forward;
  return `${selected[0]}:${selected[1]}:${selected[2].join(",")}`;
};
const rawLift = (raw: Vec3, wrapped: Vec3): Int3 => [
  Math.round(raw[0] - wrapped[0]),
  Math.round(raw[1] - wrapped[1]),
  Math.round(raw[2] - wrapped[2]),
];

function expandSites(structure: CrystalStructure): ExpandedSite[] {
  if (!structure.cell) return [];
  if (
    structure.atoms.length * structure.symmetryOperations.length >
    MAX_EXPANDED_SITES
  )
    throw new Error(
      `Symmetry expansion would exceed the ${MAX_EXPANDED_SITES.toLocaleString()} site safety limit`,
    );
  const sites: ExpandedSite[] = [];
  for (const atom of structure.atoms) {
    if (!atom.fractional) continue;
    const generated: { position: Vec3; operationIds: number[] }[] = [];
    for (const operation of structure.symmetryOperations) {
      const wrapped = wrapFractional(applySymmetry(operation, atom.fractional));
      const existing = generated.find(
        ({ position }) =>
          periodicDistance(position, wrapped, structure.cell!).distance <
          POSITION_TOLERANCE_ANGSTROM,
      );
      if (existing) existing.operationIds.push(operation.id);
      else generated.push({ position: wrapped, operationIds: [operation.id] });
    }
    generated.sort(
      (a, b) =>
        a.position[0] - b.position[0] ||
        a.position[1] - b.position[1] ||
        a.position[2] - b.position[2],
    );
    for (const generatedSite of generated) {
      const aliases = [...generatedSite.operationIds].sort((a, b) => a - b);
      sites.push({
        id: sites.length,
        sourceAtomId: atom.id,
        representativeSymmetryOperationId: aliases[0],
        symmetryOperationAliases: aliases,
        wrappedFractional: generatedSite.position,
        occupancy: atom.occupancy,
        disorderAssembly: atom.disorderAssembly,
        disorderGroup: atom.disorderGroup,
      });
    }
  }
  return sites;
}

interface SiteIndex {
  readonly bucketCounts: readonly [number, number, number];
  readonly bucketsBySource: ReadonlyMap<
    number,
    ReadonlyMap<string, readonly ExpandedSite[]>
  >;
}

const bucketCoordinate = (value: number, count: number) =>
  Math.min(count - 1, Math.floor(value * count));
const bucketKey = (coordinates: readonly number[]) => coordinates.join(",");

function buildSiteIndex(
  structure: CrystalStructure,
  sites: readonly ExpandedSite[],
): SiteIndex {
  const inverse = structure.cell!.cartesianToFractional;
  const bucketCounts = [0, 1, 2].map((axis) => {
    const rowNorm = Math.hypot(
      inverse[axis * 3],
      inverse[axis * 3 + 1],
      inverse[axis * 3 + 2],
    );
    const fractionalTolerance = Math.max(
      POSITION_TOLERANCE_ANGSTROM * rowNorm,
      1e-12,
    );
    return Math.max(
      1,
      Math.min(1_000_000, Math.floor(1 / fractionalTolerance)),
    );
  }) as [number, number, number];
  const bucketsBySource = new Map<number, Map<string, ExpandedSite[]>>();
  for (const site of sites) {
    let buckets = bucketsBySource.get(site.sourceAtomId);
    if (!buckets) {
      buckets = new Map();
      bucketsBySource.set(site.sourceAtomId, buckets);
    }
    const key = bucketKey(
      site.wrappedFractional.map((value, axis) =>
        bucketCoordinate(value, bucketCounts[axis]),
      ),
    );
    const bucket = buckets.get(key);
    if (bucket) bucket.push(site);
    else buckets.set(key, [site]);
  }
  return { bucketCounts, bucketsBySource };
}

function findSite(
  structure: CrystalStructure,
  index: SiteIndex,
  sourceAtomId: number,
  wrapped: Vec3,
): ExpandedSite | undefined {
  const buckets = index.bucketsBySource.get(sourceAtomId);
  if (!buckets) return;
  const center = wrapped.map((value, axis) =>
    bucketCoordinate(value, index.bucketCounts[axis]),
  );
  const visitedBuckets = new Set<string>();
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (let c = -1; c <= 1; c++) {
        const offsets = [a, b, c];
        const key = bucketKey(
          center.map((value, axis) => {
            const count = index.bucketCounts[axis];
            return (value + offsets[axis] + count) % count;
          }),
        );
        if (visitedBuckets.has(key)) continue;
        visitedBuckets.add(key);
        for (const site of buckets.get(key) ?? [])
          if (
            periodicDistance(site.wrappedFractional, wrapped, structure.cell!)
              .distance < POSITION_TOLERANCE_ANGSTROM
          )
            return site;
      }
}

function validateExplicitBondOrbitWork(structure: CrystalStructure) {
  const checks =
    structure.explicitBonds.length * structure.symmetryOperations.length;
  if (!Number.isSafeInteger(checks) || checks > MAX_EXPLICIT_BOND_ORBIT_CHECKS)
    throw new Error(
      `Explicit bond symmetry expansion exceeds the ${MAX_EXPLICIT_BOND_ORBIT_CHECKS.toLocaleString()} orbit-check safety limit`,
    );
}

function explicitBondOrbit(
  structure: CrystalStructure,
  sites: readonly ExpandedSite[],
  warnings: Diagnostic[],
): PeriodicBond[] {
  if (!structure.cell) return [];
  const edges = new Map<string, Omit<PeriodicBond, "id">>();
  const atomsById = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const siteIndex = buildSiteIndex(structure, sites);
  let orbitChecks = 0;
  for (const bond of structure.explicitBonds) {
    const atomA = atomsById.get(bond.atomA);
    const atomB = atomsById.get(bond.atomB);
    const operationA = resolveSymmetryOperation(
      structure.symmetryOperations,
      bond.symmetryA?.operationOrdinal,
    );
    const operationB = resolveSymmetryOperation(
      structure.symmetryOperations,
      bond.symmetryB?.operationOrdinal,
    );
    if (
      !atomA?.fractional ||
      !atomB?.fractional ||
      !operationA ||
      !operationB
    ) {
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Could not resolve expanded endpoints for bond ${atomA?.label ?? bond.atomA}–${atomB?.label ?? bond.atomB}`,
      });
      continue;
    }
    const endpointA = add(
      applySymmetry(operationA, atomA.fractional),
      bond.symmetryA?.cellOffset ?? ZERO,
    );
    const endpointB = add(
      applySymmetry(operationB, atomB.fractional),
      bond.symmetryB?.cellOffset ?? ZERO,
    );
    for (const orbitOperation of structure.symmetryOperations) {
      orbitChecks++;
      if (orbitChecks > MAX_EXPLICIT_BOND_ORBIT_CHECKS)
        throw new Error(
          `Explicit bond symmetry expansion exceeds the ${MAX_EXPLICIT_BOND_ORBIT_CHECKS.toLocaleString()} orbit-check safety limit`,
        );
      const rawA = applySymmetry(orbitOperation, endpointA);
      const rawB = applySymmetry(orbitOperation, endpointB);
      const wrappedA = wrapFractional(rawA);
      const wrappedB = wrapFractional(rawB);
      const siteA = findSite(structure, siteIndex, bond.atomA, wrappedA);
      const siteB = findSite(structure, siteIndex, bond.atomB, wrappedB);
      if (!siteA || !siteB) {
        warnings.push({
          severity: "warning",
          category: "source",
          message: `Could not resolve a symmetry-expanded endpoint for bond ${atomA.label}–${atomB.label}`,
        });
        continue;
      }
      const shift = intSub(rawLift(rawB, wrappedB), rawLift(rawA, wrappedA));
      const key = edgeKey(siteA.id, siteB.id, shift);
      if (!edges.has(key)) {
        if (edges.size >= MAX_DISPLAY_BONDS)
          throw new Error(
            `Symmetry-expanded bonds exceed the ${MAX_DISPLAY_BONDS.toLocaleString()} display-bond safety limit`,
          );
        const distance = norm(
          matVec(
            structure.cell.fractionalToCartesian,
            sub(add(siteB.wrappedFractional, shift), siteA.wrappedFractional),
          ),
        );
        if (
          bond.reportedDistance !== undefined &&
          Math.abs(distance - bond.reportedDistance) > 0.15
        )
          warnings.push({
            severity: "warning",
            category: "source",
            message: `Expanded bond ${atomA.label}–${atomB.label} is ${distance.toFixed(3)} Å, differing from the reported ${bond.reportedDistance.toFixed(3)} Å`,
          });
        edges.set(key, {
          siteA: siteA.id,
          siteB: siteB.id,
          shiftAToB: shift,
          source: "explicit",
          order: bond.order,
          reportedDistance: bond.reportedDistance,
        });
      }
    }
  }
  return [...edges.values()].map((edge, id) => ({ ...edge, id }));
}

function imageShiftsWithin(
  structure: CrystalStructure,
  difference: Vec3,
  maximum: number,
  excludeZero: boolean,
  budget: { checks: number },
): { shift: Int3; distance: number }[] {
  const cell = structure.cell!;
  const inverse = cell.cartesianToFractional;
  const ranges = [0, 1, 2].map((axis) => {
    const reciprocalNorm = Math.hypot(
      inverse[axis * 3],
      inverse[axis * 3 + 1],
      inverse[axis * 3 + 2],
    );
    return [
      Math.ceil(-maximum * reciprocalNorm - difference[axis] - 1e-12),
      Math.floor(maximum * reciprocalNorm - difference[axis] + 1e-12),
    ] as const;
  });
  const checks = ranges.reduce(
    (product, [minimum, maximum]) =>
      product * Math.max(0, maximum - minimum + 1),
    1,
  );
  budget.checks += checks;
  if (
    !Number.isSafeInteger(checks) ||
    !Number.isSafeInteger(budget.checks) ||
    budget.checks > MAX_BOND_SHIFT_CHECKS
  )
    throw new Error(
      `Automatic bond inference exceeds the ${MAX_BOND_SHIFT_CHECKS.toLocaleString()} shift safety limit`,
    );
  const matches: { shift: Int3; distance: number }[] = [];
  for (let a = ranges[0][0]; a <= ranges[0][1]; a++)
    for (let b = ranges[1][0]; b <= ranges[1][1]; b++)
      for (let c = ranges[2][0]; c <= ranges[2][1]; c++) {
        if (excludeZero && a === 0 && b === 0 && c === 0) continue;
        const shift: Int3 = [a || 0, b || 0, c || 0];
        const distance = norm(
          matVec(cell.fractionalToCartesian, add(difference, shift)),
        );
        if (distance <= maximum + 1e-12) matches.push({ shift, distance });
      }
  return matches;
}

function inferPeriodicBonds(
  structure: CrystalStructure,
  sites: readonly ExpandedSite[],
  explicit: readonly PeriodicBond[],
): PeriodicBond[] {
  if (!structure.cell) return [];
  const checks = (sites.length * (sites.length + 1)) / 2;
  if (checks > MAX_BOND_PAIR_CHECKS)
    throw new Error(
      `Automatic bond inference exceeds the ${MAX_BOND_PAIR_CHECKS.toLocaleString()} pair safety limit`,
    );
  const sourceAtoms = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const result: PeriodicBond[] = [];
  const shiftBudget = { checks: 0 };
  const seen = new Set(
    explicit.map((edge) => edgeKey(edge.siteA, edge.siteB, edge.shiftAToB)),
  );
  for (let i = 0; i < sites.length; i++)
    for (let j = i; j < sites.length; j++) {
      const siteA = sites[i];
      const siteB = sites[j];
      const atomA = sourceAtoms.get(siteA.sourceAtomId)!;
      const atomB = sourceAtoms.get(siteB.sourceAtomId)!;
      if (
        (atomA.element === "H" || atomA.element === "D") &&
        (atomB.element === "H" || atomB.element === "D")
      )
        continue;
      const disorderKeyA = disorderAssemblyKey(
        siteA.disorderAssembly,
        siteA.disorderGroup,
      );
      const disorderKeyB = disorderAssemblyKey(
        siteB.disorderAssembly,
        siteB.disorderGroup,
      );
      if (
        disorderKeyA &&
        disorderKeyA === disorderKeyB &&
        siteA.disorderGroup !== siteB.disorderGroup
      )
        continue;
      const maximum =
        1.2 *
        (getElement(atomA.element).covalent +
          getElement(atomB.element).covalent);
      const difference = sub(siteB.wrappedFractional, siteA.wrappedFractional);
      for (const image of imageShiftsWithin(
        structure,
        difference,
        maximum,
        i === j,
        shiftBudget,
      )) {
        if (image.distance < 0.4) continue;
        const key = edgeKey(i, j, image.shift);
        if (seen.has(key)) continue;
        if (explicit.length + result.length >= MAX_DISPLAY_BONDS)
          throw new Error(
            `Automatic bond inference exceeds the ${MAX_DISPLAY_BONDS.toLocaleString()} display-bond safety limit`,
          );
        seen.add(key);
        result.push({
          id: explicit.length + result.length,
          siteA: i,
          siteB: j,
          shiftAToB: image.shift,
          source: "inferred",
        });
      }
    }
  return result;
}

function vectorRank(vectors: readonly Int3[]): 0 | 1 | 2 | 3 {
  const rows = vectors
    .filter((vector) => !intEqual(vector, ZERO))
    .map((vector) => [...vector] as number[]);
  let rank = 0;
  for (let column = 0; column < 3 && rank < rows.length; column++) {
    let pivot = rank;
    while (pivot < rows.length && Math.abs(rows[pivot][column]) < 1e-12)
      pivot++;
    if (pivot === rows.length) continue;
    [rows[rank], rows[pivot]] = [rows[pivot], rows[rank]];
    const divisor = rows[rank][column];
    for (let c = column; c < 3; c++) rows[rank][c] /= divisor;
    for (let r = 0; r < rows.length; r++) {
      if (r === rank) continue;
      const factor = rows[r][column];
      for (let c = column; c < 3; c++) rows[r][c] -= factor * rows[rank][c];
    }
    rank++;
  }
  return Math.min(rank, 3) as 0 | 1 | 2 | 3;
}

export function classifyPeriodicComponents(
  structure: CrystalStructure,
  sites: readonly ExpandedSite[],
  bonds: readonly PeriodicBond[],
  activeSiteIds: ReadonlySet<number> = new Set(sites.map((site) => site.id)),
): MolecularComponent[] {
  const activeSites = sites
    .filter((site) => activeSiteIds.has(site.id))
    .sort((a, b) => a.id - b.id);
  const sitesById = new Map(activeSites.map((site) => [site.id, site]));
  const adjacency = new Map(
    activeSites.map((site) => [site.id, [] as { site: number; shift: Int3 }[]]),
  );
  for (const bond of bonds) {
    if (!activeSiteIds.has(bond.siteA) || !activeSiteIds.has(bond.siteB))
      continue;
    adjacency.get(bond.siteA)!.push({
      site: bond.siteB,
      shift: bond.shiftAToB,
    });
    adjacency.get(bond.siteB)!.push({
      site: bond.siteA,
      shift: intNeg(bond.shiftAToB),
    });
  }
  for (const edges of adjacency.values())
    edges.sort((a, b) => a.site - b.site || lexInt(a.shift, b.shift));
  const visited = new Set<number>();
  const sourceAtoms = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const components: MolecularComponent[] = [];
  for (const rootSite of activeSites) {
    const root = rootSite.id;
    if (visited.has(root)) continue;
    const lifts = new Map<number, Int3>([[root, ZERO]]);
    const queue = [root];
    const windings: Int3[] = [];
    visited.add(root);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const site = queue[cursor];
      const lift = lifts.get(site)!;
      for (const edge of adjacency.get(site) ?? []) {
        const proposed = intAdd(lift, edge.shift);
        const existing = lifts.get(edge.site);
        if (!existing) {
          lifts.set(edge.site, proposed);
          visited.add(edge.site);
          queue.push(edge.site);
        } else {
          const winding = intSub(existing, proposed);
          if (!intEqual(winding, ZERO)) windings.push(winding);
        }
      }
    }
    const rank = vectorRank(windings);
    let canonicalShift: Int3 = ZERO;
    if (rank === 0) {
      let centroid: Vec3 = ZERO;
      let totalWeight = 0;
      for (const [siteId, offset] of lifts) {
        const site = sitesById.get(siteId)!;
        const atom = sourceAtoms.get(site.sourceAtomId)!;
        const weight =
          Math.max(getElement(atom.element).atomicNumber, 1) * atom.occupancy;
        centroid = add(
          centroid,
          scale(add(site.wrappedFractional, offset), weight),
        );
        totalWeight += weight;
      }
      if (totalWeight > 0) centroid = scale(centroid, 1 / totalWeight);
      canonicalShift = [
        -Math.floor(centroid[0] + 1e-10),
        -Math.floor(centroid[1] + 1e-10),
        -Math.floor(centroid[2] + 1e-10),
      ];
    }
    components.push({
      templateId: root,
      kind: rank === 0 ? "finite-molecule" : "periodic-network",
      networkRank: rank,
      sites: [...lifts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([siteId, unwrapOffset]) => ({ siteId, unwrapOffset })),
      canonicalShift,
    });
  }
  return components;
}

export function preparePeriodicStructure(
  structure: CrystalStructure,
): PreparedStructure {
  if (!structure.cell || structure.sourceFormat !== "cif")
    return {
      sourceStructureId: structure.id,
      sites: [],
      bonds: [],
      components: [],
      warnings: structure.warnings,
    };
  validateExplicitBondOrbitWork(structure);
  const warnings = [...structure.warnings];
  const sites = expandSites(structure);
  const explicit = explicitBondOrbit(structure, sites, warnings);
  const inferred = inferPeriodicBonds(structure, sites, explicit);
  const bonds = [...explicit, ...inferred].map((bond, id) => ({ ...bond, id }));
  return {
    sourceStructureId: structure.id,
    sites,
    bonds,
    components: classifyPeriodicComponents(structure, sites, bonds),
    warnings,
  };
}
