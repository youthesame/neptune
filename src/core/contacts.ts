import { getElement } from "./elements";
import { add, angle, matVec, norm, sub } from "./math";
import type {
  BondedFilter,
  ContactResult,
  DisplayAtom,
  DisplayStructure,
  Int3,
  MolecularRelation,
  Vec3,
} from "./model";

export const MAX_CONTACT_RESULTS = 10_000;
const MAX_CONTACT_PAIR_CHECKS = 5_000_000;
const MAX_HYDROGEN_BOND_CANDIDATES = 100_000;
const MAX_HYDROGEN_BOND_ADJACENCY_PER_ATOM = 4_096;
const MAX_ACCEPTOR_CANDIDATES_PER_HYDROGEN = 4_096;
const MAX_DONORS_PER_HYDROGEN = 64;
const MAX_HYDROGENS_PER_DONOR = 64;
const MAX_GEOMETRY_CANDIDATES_PER_HYDROGEN = 16_384;
const MAX_HYDROGEN_BOND_GEOMETRY_CANDIDATES = 100_000;
const ZERO: Int3 = [0, 0, 0];

export interface PairContactQuery {
  readonly elementA?: string | "*";
  readonly elementB?: string | "*";
  readonly stableAtomIdsA?: readonly string[];
  readonly stableAtomIdsB?: readonly string[];
  readonly minimumDistance: number;
  readonly maximumDistance: number;
  readonly bonded?: BondedFilter;
  readonly relation?: MolecularRelation;
  /** Legacy aliases retained for the current UI while it migrates. */
  readonly includeBonded?: boolean;
  readonly intermolecularOnly?: boolean;
  readonly mode?: "pair" | "vdw" | "donor-acceptor";
  readonly vdwTolerance?: number;
}
export interface HydrogenBondOptions {
  readonly maxHydrogenAcceptorDistance?: number;
  readonly maxDonorAcceptorDistance?: number;
  readonly minAngle?: number;
  readonly bonded?: BondedFilter;
  readonly relation?: MolecularRelation;
  /** Legacy option name. */
  readonly maxDistance?: number;
  readonly intermolecularOnly?: boolean;
}

const intNeg = (shift: Int3): Int3 => [
  -shift[0] || 0,
  -shift[1] || 0,
  -shift[2] || 0,
];
const intSub = (a: Int3, b: Int3): Int3 => [
  a[0] - b[0] || 0,
  a[1] - b[1] || 0,
  a[2] - b[2] || 0,
];
const isZeroShift = (shift: Int3) => shift.every((value) => value === 0);
const tupleKey = (a: number, b: number, shift: Int3): string => {
  if (a < b || (a === b && shift.join(",") <= intNeg(shift).join(",")))
    return `${a}:${b}:${shift.join(",")}`;
  return `${b}:${a}:${intNeg(shift).join(",")}`;
};
const directedBondKey = (a: number, b: number, shift: Int3) =>
  `${a}:${b}:${shift.join(",")}`;

function isIntermolecular(
  atomA: DisplayAtom,
  atomB: DisplayAtom,
  shift: Int3,
): boolean {
  if (
    atomA.componentKind === "periodic-network" &&
    atomB.componentKind === "periodic-network" &&
    atomA.componentTemplateId === atomB.componentTemplateId
  )
    return false;
  return (
    atomA.componentInstanceId !== atomB.componentInstanceId ||
    !isZeroShift(shift)
  );
}
function relationMatches(
  intermolecular: boolean,
  relation: MolecularRelation,
): boolean {
  return (
    relation === "all" ||
    (relation === "intermolecular" && intermolecular) ||
    (relation === "intramolecular" && !intermolecular)
  );
}
function bondedMatches(bonded: boolean, filter: BondedFilter): boolean {
  return (
    filter === "all" ||
    (filter === "only" && bonded) ||
    (filter === "exclude" && !bonded)
  );
}
function sideMatches(
  atom: DisplayAtom,
  element: string | "*" | undefined,
  stableIds: readonly string[] | undefined,
): boolean {
  if (stableIds?.length) return stableIds.includes(atom.stableId);
  return !element || element === "*" || atom.element === element;
}
function pairMatches(a: DisplayAtom, b: DisplayAtom, query: PairContactQuery) {
  return (
    (sideMatches(a, query.elementA, query.stableAtomIdsA) &&
      sideMatches(b, query.elementB, query.stableAtomIdsB)) ||
    (sideMatches(b, query.elementA, query.stableAtomIdsA) &&
      sideMatches(a, query.elementB, query.stableAtomIdsB))
  );
}

interface PeriodicPair {
  readonly atomA: DisplayAtom;
  readonly atomB: DisplayAtom;
  readonly shift: Int3;
  readonly endpointB: Vec3;
  readonly distance: number;
}

function enumeratePairs(
  display: DisplayStructure,
  cutoff: number,
  visit: (pair: PeriodicPair) => boolean | void,
): void {
  const seen = new Set<string>();
  let checks = 0;
  if (display.packing.scope !== "unit-cell" || !display.cell) {
    for (let i = 0; i < display.atoms.length; i++)
      for (let j = i + 1; j < display.atoms.length; j++) {
        checks++;
        if (checks > MAX_CONTACT_PAIR_CHECKS)
          throw new Error(
            `Contact analysis exceeds the ${MAX_CONTACT_PAIR_CHECKS.toLocaleString()} pair safety limit`,
          );
        const distance = norm(
          sub(display.atoms[j].cartesian, display.atoms[i].cartesian),
        );
        if (
          distance <= cutoff + 1e-12 &&
          visit({
            atomA: display.atoms[i],
            atomB: display.atoms[j],
            shift: ZERO,
            endpointB: display.atoms[j].cartesian,
            distance,
          }) === false
        )
          return;
      }
    return;
  }
  const inverse = display.cell.cartesianToFractional;
  const reciprocalNorms = [
    Math.hypot(inverse[0], inverse[1], inverse[2]),
    Math.hypot(inverse[3], inverse[4], inverse[5]),
    Math.hypot(inverse[6], inverse[7], inverse[8]),
  ];
  for (let i = 0; i < display.atoms.length; i++)
    for (let j = i; j < display.atoms.length; j++) {
      const atomA = display.atoms[i];
      const atomB = display.atoms[j];
      if (!atomA.fractional || !atomB.fractional) continue;
      const difference = sub(atomB.fractional, atomA.fractional);
      const ranges = reciprocalNorms.map(
        (rowNorm, axis) =>
          [
            Math.ceil(-cutoff * rowNorm - difference[axis] - 1e-12),
            Math.floor(cutoff * rowNorm - difference[axis] + 1e-12),
          ] as const,
      );
      for (let a = ranges[0][0]; a <= ranges[0][1]; a++)
        for (let b = ranges[1][0]; b <= ranges[1][1]; b++)
          for (let c = ranges[2][0]; c <= ranges[2][1]; c++) {
            const shift: Int3 = [a || 0, b || 0, c || 0];
            if (i === j && isZeroShift(shift)) continue;
            checks++;
            if (checks > MAX_CONTACT_PAIR_CHECKS)
              throw new Error(
                `Contact analysis exceeds the ${MAX_CONTACT_PAIR_CHECKS.toLocaleString()} pair safety limit`,
              );
            const key = tupleKey(i, j, shift);
            if (seen.has(key)) continue;
            seen.add(key);
            const endpointB = add(
              atomB.cartesian,
              matVec(display.cell.fractionalToCartesian, shift),
            );
            const distance = norm(sub(endpointB, atomA.cartesian));
            if (
              distance <= cutoff + 1e-12 &&
              visit({ atomA, atomB, shift, endpointB, distance }) === false
            )
              return;
          }
    }
}

function bondTuples(display: DisplayStructure): Set<string> {
  const tuples = new Set<string>();
  for (const bond of display.bonds) {
    const shift = bond.periodicShift ?? bond.cellOffsetB ?? ZERO;
    tuples.add(
      directedBondKey(bond.atomAInstanceId, bond.atomBInstanceId, shift),
    );
    tuples.add(
      directedBondKey(
        bond.atomBInstanceId,
        bond.atomAInstanceId,
        intNeg(shift),
      ),
    );
  }
  return tuples;
}

export function findContacts(
  display: DisplayStructure,
  query: PairContactQuery,
): ContactResult[] {
  if (
    ![query.minimumDistance, query.maximumDistance].every(Number.isFinite) ||
    query.minimumDistance < 0 ||
    query.maximumDistance > 10 ||
    query.minimumDistance > query.maximumDistance
  )
    throw new Error(
      "Contact distances must satisfy 0 ≤ minimum ≤ maximum ≤ 10 Å",
    );
  const bondedFilter =
    query.bonded ?? (query.includeBonded === false ? "exclude" : "all");
  const relation =
    query.relation ?? (query.intermolecularOnly ? "intermolecular" : "all");
  const bonds = bondTuples(display);
  const out: ContactResult[] = [];
  enumeratePairs(display, query.maximumDistance, (pair) => {
    if (!pairMatches(pair.atomA, pair.atomB, query)) return;
    if (pair.distance < query.minimumDistance - 1e-12) return;
    const bonded = bonds.has(
      directedBondKey(pair.atomA.instanceId, pair.atomB.instanceId, pair.shift),
    );
    if (!bondedMatches(bonded, bondedFilter)) return;
    const intermolecular = isIntermolecular(pair.atomA, pair.atomB, pair.shift);
    if (!relationMatches(intermolecular, relation)) return;
    const radiusSum =
      getElement(pair.atomA.element).vdw + getElement(pair.atomB.element).vdw;
    const gap = pair.distance - radiusSum;
    if (query.mode === "vdw" && gap >= (query.vdwTolerance ?? 0)) return;
    out.push({
      id: tupleKey(pair.atomA.instanceId, pair.atomB.instanceId, pair.shift),
      atomAInstanceId: pair.atomA.instanceId,
      atomBInstanceId: pair.atomB.instanceId,
      atomAStableId: pair.atomA.stableId,
      atomBStableId: pair.atomB.stableId,
      labelA: pair.atomA.label,
      labelB: pair.atomB.label,
      elementA: pair.atomA.element,
      elementB: pair.atomB.element,
      distance: pair.distance,
      latticeShift: pair.shift,
      bonded,
      intermolecular,
      radiusSum: query.mode === "vdw" ? radiusSum : undefined,
      gap: query.mode === "vdw" ? gap : undefined,
    });
    if (out.length >= MAX_CONTACT_RESULTS) return false;
  });
  return out;
}

/**
 * Neptune hydrogen-bond-like contacts are a deliberately incomplete geometric
 * heuristic. They use explicit H/D atoms only and are neither proprietary nor
 * database-derived; no chemical perception or implicit hydrogens are added.
 */
export function findHydrogenBondLike(
  display: DisplayStructure,
  options: HydrogenBondOptions = {},
): ContactResult[] {
  const maxHA =
    options.maxHydrogenAcceptorDistance ?? options.maxDistance ?? 2.6;
  const maxDA = options.maxDonorAcceptorDistance ?? 3.5;
  const minAngle = options.minAngle ?? 120;
  const relation =
    options.relation ?? (options.intermolecularOnly ? "intermolecular" : "all");
  const bondedFilter = options.bonded ?? "exclude";
  if (
    ![maxHA, maxDA, minAngle].every(Number.isFinite) ||
    maxHA <= 0 ||
    maxDA <= 0 ||
    minAngle < 0 ||
    minAngle > 180
  )
    throw new Error("Invalid hydrogen-bond-like geometric criteria");

  const donorElements = new Set(["N", "O", "S"]);
  const directed = new Map<number, { atom: DisplayAtom; shift: Int3 }[]>();
  const appendNeighbor = (
    atom: DisplayAtom,
    neighbor: { atom: DisplayAtom; shift: Int3 },
  ) => {
    const neighbors = directed.get(atom.instanceId);
    if (neighbors) {
      if (neighbors.length >= MAX_HYDROGEN_BOND_ADJACENCY_PER_ATOM)
        throw new Error(
          `Hydrogen-bond analysis exceeds the ${MAX_HYDROGEN_BOND_ADJACENCY_PER_ATOM.toLocaleString()} bonded-neighbor-per-atom safety limit`,
        );
      neighbors.push(neighbor);
    } else directed.set(atom.instanceId, [neighbor]);
  };
  for (const bond of display.bonds) {
    const atomA = display.atoms[bond.atomAInstanceId];
    const atomB = display.atoms[bond.atomBInstanceId];
    const shift = bond.periodicShift ?? bond.cellOffsetB ?? ZERO;
    appendNeighbor(atomA, { atom: atomB, shift });
    appendNeighbor(atomB, { atom: atomA, shift: intNeg(shift) });
  }
  for (const atom of display.atoms) {
    const neighbors = directed.get(atom.instanceId) ?? [];
    if (atom.element === "H" || atom.element === "D") {
      let donors = 0;
      for (const neighbor of neighbors)
        if (donorElements.has(neighbor.atom.element)) donors++;
      if (donors > MAX_DONORS_PER_HYDROGEN)
        throw new Error(
          `Hydrogen-bond analysis exceeds the ${MAX_DONORS_PER_HYDROGEN.toLocaleString()} donors-per-hydrogen safety limit`,
        );
    } else if (donorElements.has(atom.element)) {
      let hydrogens = 0;
      for (const neighbor of neighbors)
        if (neighbor.atom.element === "H" || neighbor.atom.element === "D")
          hydrogens++;
      if (hydrogens > MAX_HYDROGENS_PER_DONOR)
        throw new Error(
          `Hydrogen-bond analysis exceeds the ${MAX_HYDROGENS_PER_DONOR.toLocaleString()} hydrogens-per-donor safety limit`,
        );
    }
  }
  const bondSet = bondTuples(display);
  const ordinaryAcceptors = new Set(["N", "O", "S", "F"]);
  const halogenAcceptors = new Set(["Cl", "Br", "I"]);
  const acceptorAllowed = (atom: DisplayAtom) => {
    if ((atom.formalCharge ?? 0) > 0) return false;
    if (halogenAcceptors.has(atom.element)) return (atom.formalCharge ?? 0) < 0;
    if (!ordinaryAcceptors.has(atom.element)) return false;
    if (
      atom.element === "N" &&
      (directed.get(atom.instanceId)?.length ?? 0) >= 4
    )
      return false;
    return true;
  };

  const byHydrogen = new Map<number, PeriodicPair[]>();
  let hydrogenAcceptorCandidates = 0;
  const appendCandidate = (hydrogenId: number, pair: PeriodicPair) => {
    if (hydrogenAcceptorCandidates >= MAX_HYDROGEN_BOND_CANDIDATES)
      throw new Error(
        `Hydrogen-bond analysis exceeds the ${MAX_HYDROGEN_BOND_CANDIDATES.toLocaleString()} candidate safety limit`,
      );
    const candidates = byHydrogen.get(hydrogenId);
    if (candidates) {
      if (candidates.length >= MAX_ACCEPTOR_CANDIDATES_PER_HYDROGEN)
        throw new Error(
          `Hydrogen-bond analysis exceeds the ${MAX_ACCEPTOR_CANDIDATES_PER_HYDROGEN.toLocaleString()} acceptor-candidates-per-hydrogen safety limit`,
        );
      candidates.push(pair);
    } else byHydrogen.set(hydrogenId, [pair]);
    hydrogenAcceptorCandidates++;
  };
  enumeratePairs(display, maxHA, (pair) => {
    const forwardCandidate =
      (pair.atomA.element === "H" || pair.atomA.element === "D") &&
      acceptorAllowed(pair.atomB);
    const reverseCandidate =
      (pair.atomB.element === "H" || pair.atomB.element === "D") &&
      acceptorAllowed(pair.atomA);
    if (forwardCandidate) appendCandidate(pair.atomA.instanceId, pair);
    if (reverseCandidate)
      appendCandidate(pair.atomB.instanceId, {
        atomA: pair.atomB,
        atomB: pair.atomA,
        shift: intNeg(pair.shift),
        endpointB: display.cell
          ? add(
              pair.atomA.cartesian,
              matVec(display.cell.fractionalToCartesian, intNeg(pair.shift)),
            )
          : pair.atomA.cartesian,
        distance: pair.distance,
      });
  });
  let geometryCandidates = 0;
  for (const hydrogen of display.atoms) {
    if (hydrogen.element !== "H" && hydrogen.element !== "D") continue;
    let donors = 0;
    for (const edge of directed.get(hydrogen.instanceId) ?? [])
      if (donorElements.has(edge.atom.element)) donors++;
    const candidates = byHydrogen.get(hydrogen.instanceId)?.length ?? 0;
    const checks = donors * candidates;
    if (
      !Number.isSafeInteger(checks) ||
      checks > MAX_GEOMETRY_CANDIDATES_PER_HYDROGEN
    )
      throw new Error(
        `Hydrogen-bond analysis exceeds the ${MAX_GEOMETRY_CANDIDATES_PER_HYDROGEN.toLocaleString()} geometry-candidates-per-hydrogen safety limit`,
      );
    geometryCandidates += checks;
    if (
      !Number.isSafeInteger(geometryCandidates) ||
      geometryCandidates > MAX_HYDROGEN_BOND_GEOMETRY_CANDIDATES
    )
      throw new Error(
        `Hydrogen-bond analysis exceeds the ${MAX_HYDROGEN_BOND_GEOMETRY_CANDIDATES.toLocaleString()} geometry-candidate safety limit`,
      );
  }
  const out: ContactResult[] = [];
  for (const hydrogen of display.atoms) {
    if (hydrogen.element !== "H" && hydrogen.element !== "D") continue;
    for (const donorEdge of directed.get(hydrogen.instanceId) ?? []) {
      const donor = donorEdge.atom;
      if (!donorElements.has(donor.element)) continue;
      const donorPoint = display.cell
        ? add(
            donor.cartesian,
            matVec(display.cell.fractionalToCartesian, donorEdge.shift),
          )
        : donor.cartesian;
      for (const pair of byHydrogen.get(hydrogen.instanceId) ?? []) {
        const acceptor = pair.atomB;
        if (
          !acceptorAllowed(acceptor) ||
          acceptor.instanceId === donor.instanceId
        )
          continue;
        const donorAcceptorDistance = norm(sub(pair.endpointB, donorPoint));
        if (donorAcceptorDistance > maxDA + 1e-12) continue;
        const geometry = angle(donorPoint, hydrogen.cartesian, pair.endpointB);
        if (!geometry.valid || geometry.value < minAngle - 1e-12) continue;
        const bonded =
          bondSet.has(
            directedBondKey(
              hydrogen.instanceId,
              acceptor.instanceId,
              pair.shift,
            ),
          ) ||
          bondSet.has(
            directedBondKey(
              donor.instanceId,
              acceptor.instanceId,
              intSub(pair.shift, donorEdge.shift),
            ),
          );
        if (!bondedMatches(bonded, bondedFilter)) continue;
        const intermolecular = isIntermolecular(
          donor,
          acceptor,
          intSub(pair.shift, donorEdge.shift),
        );
        if (!relationMatches(intermolecular, relation)) continue;
        out.push({
          id: `hb:${donor.instanceId}:${hydrogen.instanceId}:${acceptor.instanceId}:${pair.shift.join(",")}`,
          atomAInstanceId: hydrogen.instanceId,
          atomBInstanceId: acceptor.instanceId,
          atomAStableId: hydrogen.stableId,
          atomBStableId: acceptor.stableId,
          labelA: `${donor.label}–${hydrogen.label}`,
          labelB: acceptor.label,
          elementA: hydrogen.element,
          elementB: acceptor.element,
          distance: pair.distance,
          donorAcceptorDistance,
          latticeShift: pair.shift,
          bonded,
          intermolecular,
          angle: geometry.value,
        });
        if (out.length >= MAX_CONTACT_RESULTS) return out;
      }
    }
  }
  return out;
}

const csvCell = (value: string | number) => {
  if (typeof value === "number")
    return `"${Number.isFinite(value) ? String(value) : ""}"`;
  let text = value;
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
export function contactsToCsv(contacts: readonly ContactResult[]): string {
  const rows = contacts.map((contact) =>
    [
      contact.labelA,
      contact.labelB,
      contact.distance,
      contact.donorAcceptorDistance ?? "",
      contact.angle ?? "",
      contact.radiusSum ?? "",
      contact.gap ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return `atom_a,atom_b,distance_A,donor_acceptor_distance_A,angle_deg,radius_sum_A,gap_A\r\n${rows.join("\r\n")}\r\n`;
}
