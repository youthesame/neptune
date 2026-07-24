import { getElement } from "./elements";
import { add, dot, matVec, norm, scale, sub } from "./math";
import type {
  ComponentSite,
  DisorderFilter,
  Int3,
  Mat3,
  PackingSimilarityResult,
  PeriodicBond,
  PreparedComparisonStructure,
  Vec3,
} from "./model";
import { disorderAssemblyKey, showAllDisorder } from "./model";

interface MoleculeDescriptor {
  readonly signature: string;
  readonly centroidFractional: Vec3;
  readonly centroidCartesian: Vec3;
  readonly radiusOfGyration: number;
  readonly q: Mat3;
  readonly t?: Mat3;
}
interface NeighborDescriptor {
  readonly signature: string;
  readonly rho: number;
  readonly orientation?: number;
  readonly radialI?: number;
  readonly radialJ?: number;
}
interface Environment {
  readonly signature: string;
  readonly neighbors: readonly NeighborDescriptor[];
  readonly key: string;
}
interface DistanceParts {
  readonly total: number;
  readonly distance: number;
  readonly orientationShape: number;
}

const frobenius = (a: Mat3, b: Mat3) =>
  a.reduce((sum, value, index) => sum + value * b[index], 0);
const matrixVectorQuadratic = (matrix: Mat3, vector: Vec3) =>
  dot(vector, matVec(matrix, vector));
const visibility = (
  assembly: string | undefined,
  group: string | undefined,
  filter: DisorderFilter,
) => {
  const key = disorderAssemblyKey(assembly, group);
  if (!key || !group) return filter.showCommon;
  const groups = filter.visibleGroupsByAssembly[key];
  return !groups || groups.includes(group);
};
const intAdd = (a: Int3, b: Int3): Int3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const intNeg = (a: Int3): Int3 => [-a[0] || 0, -a[1] || 0, -a[2] || 0];
const intEqual = (a: Int3, b: Int3) =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function activeFragments(
  active: readonly ComponentSite[],
  bonds: readonly PeriodicBond[],
): ComponentSite[][] | string {
  const byId = new Map(active.map((site) => [site.siteId, site]));
  const adjacency = new Map<number, { siteId: number; shift: Int3 }[]>();
  for (const site of active) adjacency.set(site.siteId, []);
  for (const bond of bonds) {
    if (!byId.has(bond.siteA) || !byId.has(bond.siteB)) continue;
    adjacency.get(bond.siteA)!.push({
      siteId: bond.siteB,
      shift: bond.shiftAToB,
    });
    adjacency.get(bond.siteB)!.push({
      siteId: bond.siteA,
      shift: intNeg(bond.shiftAToB),
    });
  }
  const visited = new Set<number>();
  const fragments: ComponentSite[][] = [];
  for (const start of active) {
    if (visited.has(start.siteId)) continue;
    const lifts = new Map<number, Int3>([[start.siteId, [0, 0, 0]]]);
    const queue = [start.siteId];
    const fragment: ComponentSite[] = [];
    visited.add(start.siteId);
    while (queue.length) {
      const siteId = queue.shift()!;
      const lift = lifts.get(siteId)!;
      fragment.push({ ...byId.get(siteId)!, unwrapOffset: lift });
      for (const edge of adjacency.get(siteId) ?? []) {
        const proposed = intAdd(lift, edge.shift);
        const known = lifts.get(edge.siteId);
        if (known) {
          if (!intEqual(known, proposed))
            return "Periodic networks do not have finite molecular environments";
          continue;
        }
        lifts.set(edge.siteId, proposed);
        visited.add(edge.siteId);
        queue.push(edge.siteId);
      }
    }
    fragments.push(fragment.sort((a, b) => a.siteId - b.siteId));
  }
  return fragments;
}

function moleculeDescriptors(
  input: PreparedComparisonStructure,
  includeHydrogen: boolean,
): MoleculeDescriptor[] | string {
  const { structure, prepared } = input;
  if (!structure.cell) return "A valid unit cell is required";
  const filter = input.disorderFilter ?? showAllDisorder;
  const sourceAtoms = new Map(structure.atoms.map((atom) => [atom.id, atom]));
  const sites = new Map(prepared.sites.map((site) => [site.id, site]));
  const activeSiteIds = new Set(
    prepared.sites
      .filter((site) => {
        const atom = sourceAtoms.get(site.sourceAtomId)!;
        return (
          visibility(site.disorderAssembly, site.disorderGroup, filter) &&
          (includeHydrogen || (atom.element !== "H" && atom.element !== "D"))
        );
      })
      .map((site) => site.id),
  );
  const degree = new Map<number, number>();
  for (const bond of prepared.bonds) {
    if (!activeSiteIds.has(bond.siteA) || !activeSiteIds.has(bond.siteB))
      continue;
    degree.set(bond.siteA, (degree.get(bond.siteA) ?? 0) + 1);
    degree.set(bond.siteB, (degree.get(bond.siteB) ?? 0) + 1);
  }
  const descriptors: MoleculeDescriptor[] = [];
  for (const component of prepared.components) {
    const activeSites = component.sites.filter(({ siteId }) =>
      activeSiteIds.has(siteId),
    );
    if (!activeSites.length) continue;
    const fragments = activeFragments(activeSites, prepared.bonds);
    if (typeof fragments === "string") return fragments;
    for (const active of fragments) {
      const points = active.map(({ siteId, unwrapOffset }) => {
        const site = sites.get(siteId)!;
        const atom = sourceAtoms.get(site.sourceAtomId)!;
        const fractional = add(
          add(site.wrappedFractional, unwrapOffset),
          component.canonicalShift,
        );
        return {
          siteId,
          atom,
          fractional,
          cartesian: matVec(structure.cell!.fractionalToCartesian, fractional),
          weight:
            Math.max(getElement(atom.element).atomicNumber, 1) * site.occupancy,
        };
      });
      const totalWeight = points.reduce((sum, point) => sum + point.weight, 0);
      if (totalWeight <= 0) continue;
      const centroidCartesian = scale(
        points.reduce<Vec3>(
          (sum, point) => add(sum, scale(point.cartesian, point.weight)),
          [0, 0, 0],
        ),
        1 / totalWeight,
      );
      const centroidFractional = matVec(
        structure.cell.cartesianToFractional,
        centroidCartesian,
      );
      const second = Array(9).fill(0) as number[];
      for (const point of points) {
        const delta = sub(point.cartesian, centroidCartesian);
        for (let row = 0; row < 3; row++)
          for (let column = 0; column < 3; column++)
            second[row * 3 + column] +=
              point.weight * delta[row] * delta[column];
      }
      for (let index = 0; index < 9; index++) second[index] /= totalWeight;
      const trace = second[0] + second[4] + second[8];
      const radiusOfGyration = Math.sqrt(Math.max(trace, 0));
      const q = (trace > 1e-14
        ? second.map((value) => value / trace)
        : [1 / 3, 0, 0, 0, 1 / 3, 0, 0, 0, 1 / 3]) as unknown as Mat3;
      const t = q.map(
        (value, index) => value - (index % 4 === 0 ? 1 / 3 : 0),
      ) as unknown as Mat3;
      const anisotropy = Math.sqrt(frobenius(t, t));
      const elementCounts = new Map<string, number>();
      const degreeTuples: string[] = [];
      for (const point of points) {
        elementCounts.set(
          point.atom.element,
          (elementCounts.get(point.atom.element) ?? 0) + 1,
        );
        degreeTuples.push(
          `${point.atom.element}:${degree.get(point.siteId) ?? 0}`,
        );
      }
      const signature = `${[...elementCounts.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([element, count]) => `${element}${count}`)
        .join("")}|${degreeTuples.sort().join(",")}`;
      descriptors.push({
        signature,
        centroidFractional,
        centroidCartesian,
        radiusOfGyration,
        q,
        t: anisotropy >= 1e-6 ? t : undefined,
      });
    }
  }
  return descriptors.length
    ? descriptors
    : "No usable finite molecular environment";
}

interface CandidateNeighbor {
  readonly molecule: MoleculeDescriptor;
  readonly displacement: Vec3;
  readonly distance: number;
}
const candidateOrder = (a: CandidateNeighbor, b: CandidateNeighbor) =>
  a.distance - b.distance ||
  a.molecule.signature.localeCompare(b.molecule.signature) ||
  a.displacement[0] - b.displacement[0] ||
  a.displacement[1] - b.displacement[1] ||
  a.displacement[2] - b.displacement[2];
function retainNearest(
  candidates: CandidateNeighbor[],
  candidate: CandidateNeighbor,
  count: number,
) {
  candidates.push(candidate);
  candidates.sort(candidateOrder);
  if (candidates.length > count) candidates.pop();
}

function environmentFor(
  molecules: readonly MoleculeDescriptor[],
  centerIndex: number,
  cell: NonNullable<PreparedComparisonStructure["structure"]["cell"]>,
  neighborCount: number,
  budget: { checks: number },
): Environment {
  const center = molecules[centerIndex];
  const nearest: CandidateNeighbor[] = [];
  const cubeRadius = Math.max(
    0,
    Math.ceil((Math.cbrt((neighborCount + 1) / molecules.length) - 1) / 2),
  );
  const consider = (moleculeIndex: number, shift: Int3) => {
    if (moleculeIndex === centerIndex && shift.every((value) => value === 0))
      return;
    if (++budget.checks > 5_000_000)
      throw new Error(
        "Packing comparison exceeds the 5,000,000 candidate safety limit",
      );
    const molecule = molecules[moleculeIndex];
    const displacement = matVec(
      cell.fractionalToCartesian,
      sub(add(molecule.centroidFractional, shift), center.centroidFractional),
    );
    retainNearest(
      nearest,
      { molecule, displacement, distance: norm(displacement) },
      neighborCount,
    );
  };
  for (let moleculeIndex = 0; moleculeIndex < molecules.length; moleculeIndex++)
    for (let a = -cubeRadius; a <= cubeRadius; a++)
      for (let b = -cubeRadius; b <= cubeRadius; b++)
        for (let c = -cubeRadius; c <= cubeRadius; c++)
          consider(moleculeIndex, [a, b, c]);

  const cutoff = nearest.at(-1)?.distance ?? 0;
  const inverse = cell.cartesianToFractional;
  const reciprocalNorms = [0, 1, 2].map((axis) =>
    Math.hypot(inverse[axis * 3], inverse[axis * 3 + 1], inverse[axis * 3 + 2]),
  );
  nearest.length = 0;
  for (
    let moleculeIndex = 0;
    moleculeIndex < molecules.length;
    moleculeIndex++
  ) {
    const difference = sub(
      molecules[moleculeIndex].centroidFractional,
      center.centroidFractional,
    );
    const ranges = reciprocalNorms.map(
      (rowNorm, axis) =>
        [
          Math.ceil(-cutoff * rowNorm - difference[axis] - 1e-12),
          Math.floor(cutoff * rowNorm - difference[axis] + 1e-12),
        ] as const,
    );
    for (let a = ranges[0][0]; a <= ranges[0][1]; a++)
      for (let b = ranges[1][0]; b <= ranges[1][1]; b++)
        for (let c = ranges[2][0]; c <= ranges[2][1]; c++)
          consider(moleculeIndex, [a || 0, b || 0, c || 0]);
  }
  const zeroRadiusScale = Math.cbrt(cell.volume / molecules.length);
  const neighbors = nearest.map((candidate) => {
    const hasDirection = candidate.distance > 1e-12;
    const direction = hasDirection
      ? scale(candidate.displacement, 1 / candidate.distance)
      : undefined;
    const molecularSize =
      center.radiusOfGyration + candidate.molecule.radiusOfGyration;
    const size = molecularSize > 1e-12 ? molecularSize : zeroRadiusScale;
    let orientation: number | undefined;
    if (center.t && candidate.molecule.t) {
      const denominator = Math.sqrt(
        frobenius(center.t, center.t) *
          frobenius(candidate.molecule.t, candidate.molecule.t),
      );
      orientation =
        denominator > 1e-14
          ? frobenius(center.t, candidate.molecule.t) / denominator
          : undefined;
    }
    return {
      signature: candidate.molecule.signature,
      rho: candidate.distance / size,
      orientation,
      radialI: direction
        ? matrixVectorQuadratic(center.q, direction)
        : undefined,
      radialJ: direction
        ? matrixVectorQuadratic(candidate.molecule.q, direction)
        : undefined,
    };
  });
  const key = JSON.stringify(
    neighbors.map((neighbor) => [
      neighbor.signature,
      neighbor.rho,
      neighbor.orientation ?? null,
      neighbor.radialI ?? null,
      neighbor.radialJ ?? null,
    ]),
  );
  return { signature: center.signature, neighbors, key };
}

function neighborDistance(
  a: NeighborDescriptor,
  b: NeighborDescriptor,
): DistanceParts {
  if (a.signature !== b.signature)
    return { total: 1, distance: 1, orientationShape: 1 };
  const terms: [number, number, "distance" | "shape"][] = [
    [0.5, Math.min(1, Math.abs(a.rho - b.rho)), "distance"],
  ];
  if (a.radialI !== undefined && b.radialI !== undefined)
    terms.push([0.15, Math.min(1, Math.abs(a.radialI - b.radialI)), "shape"]);
  if (a.radialJ !== undefined && b.radialJ !== undefined)
    terms.push([0.15, Math.min(1, Math.abs(a.radialJ - b.radialJ)), "shape"]);
  if (a.orientation !== undefined && b.orientation !== undefined)
    terms.push([
      0.2,
      Math.min(1, Math.abs(a.orientation - b.orientation) / 2),
      "shape",
    ]);
  const weight = terms.reduce((sum, [termWeight]) => sum + termWeight, 0);
  const distanceWeight = terms
    .filter(([, , kind]) => kind === "distance")
    .reduce((sum, [termWeight]) => sum + termWeight, 0);
  const total =
    terms.reduce((sum, [termWeight, value]) => sum + termWeight * value, 0) /
    weight;
  const distance =
    terms
      .filter(([, , kind]) => kind === "distance")
      .reduce((sum, [termWeight, value]) => sum + termWeight * value, 0) /
    distanceWeight;
  const shapeTerms = terms.filter(([, , kind]) => kind === "shape");
  const shapeWeight = shapeTerms.reduce(
    (sum, [termWeight]) => sum + termWeight,
    0,
  );
  const orientationShape = shapeWeight
    ? shapeTerms.reduce(
        (sum, [termWeight, value]) => sum + termWeight * value,
        0,
      ) / shapeWeight
    : 0;
  return { total, distance, orientationShape };
}

function hungarian(cost: readonly (readonly number[])[]): number[] {
  const rows = cost.length;
  const columns = cost[0]?.length ?? 0;
  const size = Math.max(rows, columns);
  const padded = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => {
      const value = cost[row]?.[column] ?? 1;
      return Number.isFinite(value) ? value : 1;
    }),
  );
  const u = Array(size + 1).fill(0);
  const v = Array(size + 1).fill(0);
  const p = Array(size + 1).fill(0);
  const way = Array(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(size + 1).fill(Infinity);
    const used = Array(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const current = padded[i0 - 1][j - 1] - u[i0] - v[j];
        if (current < minv[j] - 1e-15) {
          minv[j] = current;
          way[j] = j0;
        }
        if (minv[j] < delta - 1e-15) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const assignment = Array(rows).fill(-1);
  for (let j = 1; j <= size; j++)
    if (p[j] > 0 && p[j] <= rows && j <= columns) assignment[p[j] - 1] = j - 1;
  return assignment;
}

function environmentDistance(a: Environment, b: Environment): DistanceParts {
  const costs = a.neighbors.map((left) =>
    b.neighbors.map((right) => neighborDistance(left, right).total),
  );
  const assignment = hungarian(costs);
  let total = 0;
  let distance = 0;
  let orientationShape = 0;
  for (let index = 0; index < assignment.length; index++) {
    const target = assignment[index];
    if (target < 0) {
      total += 1;
      distance += 1;
      orientationShape += 1;
    } else {
      const parts = neighborDistance(a.neighbors[index], b.neighbors[target]);
      total += parts.total;
      distance += parts.distance;
      orientationShape += parts.orientationShape;
    }
  }
  const divisor = Math.max(a.neighbors.length, b.neighbors.length, 1);
  return {
    total: total / divisor,
    distance: distance / divisor,
    orientationShape: orientationShape / divisor,
  };
}

export const MAX_DISTINCT_PACKING_ENVIRONMENTS = 128;

function collapsedEnvironments(
  molecules: readonly MoleculeDescriptor[],
  cell: NonNullable<PreparedComparisonStructure["structure"]["cell"]>,
  neighborCount: number,
  budget: { checks: number },
): Environment[] | string {
  const result: Environment[] = [];
  for (let index = 0; index < molecules.length; index++) {
    const environment = environmentFor(
      molecules,
      index,
      cell,
      neighborCount,
      budget,
    );
    const duplicateIndex = result.findIndex(
      (candidate) =>
        candidate.signature === environment.signature &&
        environmentDistance(candidate, environment).total <= 1e-10,
    );
    if (duplicateIndex >= 0) {
      if (environment.key.localeCompare(result[duplicateIndex].key) < 0)
        result[duplicateIndex] = environment;
      continue;
    }
    if (result.length >= MAX_DISTINCT_PACKING_ENVIRONMENTS)
      return `Packing comparison is limited to ${MAX_DISTINCT_PACKING_ENVIRONMENTS} distinct molecular environments per structure`;
    result.push(environment);
  }
  return result.sort(
    (a, b) =>
      a.signature.localeCompare(b.signature) || a.key.localeCompare(b.key),
  );
}

const unavailable = (reason: string): PackingSimilarityResult => ({
  label: "Neptune local packing fingerprint score",
  heuristic: true,
  nonProprietary: true,
  environmentsReference: 0,
  environmentsCandidate: 0,
  reason,
});

/**
 * Original local geometric fingerprint. It is invariant to global translation,
 * rotation, reflection, uniform scale, atom order, equivalent cell bases, and
 * repeated equivalent environments, but is heuristic and is not CCDC packing
 * similarity or a polymorph classifier.
 */
export function compareLocalPacking(
  reference: PreparedComparisonStructure,
  candidate: PreparedComparisonStructure,
  options: { neighborCount?: number; includeHydrogen?: boolean } = {},
): PackingSimilarityResult {
  const neighborCount = options.neighborCount ?? 12;
  if (
    !Number.isInteger(neighborCount) ||
    neighborCount < 4 ||
    neighborCount > 32
  )
    throw new Error("Neighbor count must be an integer from 4 to 32");
  const includeHydrogen = options.includeHydrogen ?? true;
  const referenceMolecules = moleculeDescriptors(reference, includeHydrogen);
  if (typeof referenceMolecules === "string")
    return unavailable(referenceMolecules);
  const candidateMolecules = moleculeDescriptors(candidate, includeHydrogen);
  if (typeof candidateMolecules === "string")
    return unavailable(candidateMolecules);
  if (referenceMolecules.length > 2_000 || candidateMolecules.length > 2_000)
    return unavailable(
      "Packing comparison is limited to 2,000 finite molecules per structure",
    );
  const budget = { checks: 0 };
  const referenceEnvironments = collapsedEnvironments(
    referenceMolecules,
    reference.structure.cell!,
    neighborCount,
    budget,
  );
  if (typeof referenceEnvironments === "string")
    return unavailable(referenceEnvironments);
  const candidateEnvironments = collapsedEnvironments(
    candidateMolecules,
    candidate.structure.cell!,
    neighborCount,
    budget,
  );
  if (typeof candidateEnvironments === "string")
    return {
      ...unavailable(candidateEnvironments),
      environmentsReference: referenceEnvironments.length,
    };
  const referenceSignatures = [
    ...new Set(referenceEnvironments.map((e) => e.signature)),
  ].sort();
  const candidateSignatures = [
    ...new Set(candidateEnvironments.map((e) => e.signature)),
  ].sort();
  if (referenceSignatures.join("|") !== candidateSignatures.join("|"))
    return {
      ...unavailable("Molecular signature sets are incompatible"),
      environmentsReference: referenceEnvironments.length,
      environmentsCandidate: candidateEnvironments.length,
    };
  let total = 0;
  let distance = 0;
  let orientationShape = 0;
  let count = 0;
  for (const signature of referenceSignatures) {
    const left = referenceEnvironments.filter((e) => e.signature === signature);
    const right = candidateEnvironments.filter(
      (e) => e.signature === signature,
    );
    const costs = left.map((a) =>
      right.map((b) => environmentDistance(a, b).total),
    );
    const assignment = hungarian(costs);
    const divisor = Math.max(left.length, right.length);
    for (let index = 0; index < divisor; index++) {
      const target = assignment[index] ?? -1;
      if (index >= left.length || target < 0) {
        total += 1;
        distance += 1;
        orientationShape += 1;
      } else {
        const parts = environmentDistance(left[index], right[target]);
        total += parts.total;
        distance += parts.distance;
        orientationShape += parts.orientationShape;
      }
      count++;
    }
  }
  const crystalDistance = count ? total / count : 1;
  return {
    label: "Neptune local packing fingerprint score",
    heuristic: true,
    nonProprietary: true,
    score: 100 * Math.max(0, 1 - crystalDistance),
    crystalDistance,
    meanDistanceContribution: count ? distance / count : 1,
    meanOrientationShapeContribution: count ? orientationShape / count : 1,
    environmentsReference: referenceEnvironments.length,
    environmentsCandidate: candidateEnvironments.length,
  };
}
