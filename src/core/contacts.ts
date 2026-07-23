import { getElement } from "./elements";
import { add, angle, matVec, norm, periodicDistance, sub } from "./math";
import type { ContactResult, DisplayStructure, Int3, Vec3 } from "./model";

export const MAX_CONTACT_RESULTS = 10_000;
const MAX_CONTACT_PAIR_CHECKS = 5_000_000;

export interface PairContactQuery {
  readonly elementA: string | "*";
  readonly elementB: string | "*";
  readonly minimumDistance: number;
  readonly maximumDistance: number;
  readonly includeBonded: boolean;
  readonly intermolecularOnly: boolean;
  readonly mode?: "pair" | "vdw" | "donor-acceptor";
  readonly vdwTolerance?: number;
}
const pairMatches = (a: string, b: string, q: PairContactQuery) =>
  ((q.elementA === "*" || a === q.elementA) &&
    (q.elementB === "*" || b === q.elementB)) ||
  ((q.elementA === "*" || b === q.elementA) &&
    (q.elementB === "*" || a === q.elementB));
const isZeroShift = (shift: Int3) => shift.every((value) => value === 0);

function separation(
  display: DisplayStructure,
  atomA: (typeof display.atoms)[number],
  atomB: (typeof display.atoms)[number],
): { distance: number; latticeShift: Int3; endpointB: Vec3 } {
  if (
    display.packing.scope === "unit-cell" &&
    display.cell &&
    atomA.fractional &&
    atomB.fractional
  ) {
    const periodic = periodicDistance(
      atomA.fractional,
      atomB.fractional,
      display.cell,
    );
    const latticeShift: Int3 = [
      -periodic.latticeShift[0] || 0,
      -periodic.latticeShift[1] || 0,
      -periodic.latticeShift[2] || 0,
    ];
    return {
      distance: periodic.distance,
      latticeShift,
      endpointB: add(
        atomB.cartesian,
        matVec(display.cell.fractionalToCartesian, latticeShift),
      ),
    };
  }
  return {
    distance: norm(sub(atomA.cartesian, atomB.cartesian)),
    latticeShift: [0, 0, 0],
    endpointB: atomB.cartesian,
  };
}

export function findContacts(
  display: DisplayStructure,
  q: PairContactQuery,
): ContactResult[] {
  if (
    ![q.minimumDistance, q.maximumDistance].every(Number.isFinite) ||
    q.minimumDistance < 0 ||
    q.maximumDistance > 10 ||
    q.minimumDistance > q.maximumDistance
  )
    throw new Error(
      "Contact distances must satisfy 0 ≤ minimum ≤ maximum ≤ 10 Å",
    );
  const pairChecks = (display.atoms.length * (display.atoms.length - 1)) / 2;
  if (pairChecks > MAX_CONTACT_PAIR_CHECKS)
    throw new Error(
      `Contact analysis exceeds the ${MAX_CONTACT_PAIR_CHECKS.toLocaleString()} pair safety limit`,
    );
  const bondSet = new Set(
    display.bonds.map((bond) =>
      [bond.atomAInstanceId, bond.atomBInstanceId]
        .sort((a, b) => a - b)
        .join("-"),
    ),
  );
  const out: ContactResult[] = [];
  for (let i = 0; i < display.atoms.length; i++)
    for (let j = i + 1; j < display.atoms.length; j++) {
      const atomA = display.atoms[i],
        atomB = display.atoms[j];
      if (!pairMatches(atomA.element, atomB.element, q)) continue;
      const bonded = bondSet.has(`${i}-${j}`);
      if (!q.includeBonded && bonded) continue;
      const result = separation(display, atomA, atomB);
      const intermolecular =
        !(
          atomA.componentId === atomB.componentId &&
          atomA.key.symmetryOperationId === atomB.key.symmetryOperationId &&
          atomA.key.cellOffset.every(
            (value, index) => value === atomB.key.cellOffset[index],
          )
        ) || !isZeroShift(result.latticeShift);
      if (q.intermolecularOnly && !intermolecular) continue;
      if (
        result.distance < q.minimumDistance - 1e-12 ||
        result.distance > q.maximumDistance + 1e-12
      )
        continue;
      const gap =
        result.distance -
        getElement(atomA.element).vdw -
        getElement(atomB.element).vdw;
      if (q.mode === "vdw" && gap >= (q.vdwTolerance ?? 0)) continue;
      out.push({
        id: `${i}-${j}-${result.latticeShift.join(",")}`,
        atomAInstanceId: i,
        atomBInstanceId: j,
        labelA: atomA.label,
        labelB: atomB.label,
        elementA: atomA.element,
        elementB: atomB.element,
        distance: result.distance,
        latticeShift: result.latticeShift,
        bonded,
        intermolecular,
        gap: q.mode === "vdw" ? gap : undefined,
      });
      if (out.length >= MAX_CONTACT_RESULTS) return out;
    }
  return out;
}

export function findHydrogenBondLike(
  display: DisplayStructure,
  options = { maxDistance: 2.5, minAngle: 120, intermolecularOnly: false },
): ContactResult[] {
  const bonds = new Map<number, number[]>();
  display.bonds.forEach((bond) => {
    bonds.set(bond.atomAInstanceId, [
      ...(bonds.get(bond.atomAInstanceId) ?? []),
      bond.atomBInstanceId,
    ]);
    bonds.set(bond.atomBInstanceId, [
      ...(bonds.get(bond.atomBInstanceId) ?? []),
      bond.atomAInstanceId,
    ]);
  });
  const donors = new Set(["N", "O", "S"]),
    acceptors = new Set(["N", "O", "S", "F", "Cl", "Br", "I"]);
  const out: ContactResult[] = [];
  let checks = 0;
  for (const hydrogen of display.atoms) {
    if (hydrogen.element !== "H" && hydrogen.element !== "D") continue;
    for (const donorId of bonds.get(hydrogen.instanceId) ?? []) {
      const donor = display.atoms[donorId];
      if (!donors.has(donor.element)) continue;
      const donorPoint = separation(display, hydrogen, donor).endpointB;
      for (const acceptor of display.atoms) {
        checks++;
        if (checks > MAX_CONTACT_PAIR_CHECKS)
          throw new Error(
            `Hydrogen-bond analysis exceeds the ${MAX_CONTACT_PAIR_CHECKS.toLocaleString()} geometry-check safety limit`,
          );
        if (
          !acceptors.has(acceptor.element) ||
          acceptor.instanceId === donorId ||
          (bonds.get(hydrogen.instanceId) ?? []).includes(
            acceptor.instanceId,
          ) ||
          (bonds.get(donorId) ?? []).includes(acceptor.instanceId)
        )
          continue;
        const result = separation(display, hydrogen, acceptor);
        if (result.distance > options.maxDistance) continue;
        const geometry = angle(
          donorPoint,
          hydrogen.cartesian,
          result.endpointB,
        );
        if (!geometry.valid || geometry.value < options.minAngle) continue;
        const intermolecular =
          !(
            donor.componentId === acceptor.componentId &&
            donor.key.symmetryOperationId ===
              acceptor.key.symmetryOperationId &&
            donor.key.cellOffset.every(
              (value, index) => value === acceptor.key.cellOffset[index],
            )
          ) || !isZeroShift(result.latticeShift);
        if (options.intermolecularOnly && !intermolecular) continue;
        out.push({
          id: `hb-${donorId}-${hydrogen.instanceId}-${acceptor.instanceId}-${result.latticeShift.join(",")}`,
          atomAInstanceId: hydrogen.instanceId,
          atomBInstanceId: acceptor.instanceId,
          labelA: `${donor.label}–${hydrogen.label}`,
          labelB: acceptor.label,
          elementA: hydrogen.element,
          elementB: acceptor.element,
          distance: result.distance,
          latticeShift: result.latticeShift,
          bonded: false,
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
  let text = String(value);
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
export function contactsToCsv(contacts: readonly ContactResult[]): string {
  const rows = contacts.map((contact) =>
    [contact.labelA, contact.labelB, contact.distance, contact.angle ?? ""]
      .map(csvCell)
      .join(","),
  );
  return `atom_a,atom_b,distance_A,angle_deg\r\n${rows.join("\r\n")}\r\n`;
}
