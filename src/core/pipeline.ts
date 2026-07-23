import { getElement } from "./elements";
import {
  add,
  matVec,
  norm,
  periodicDistance,
  POSITION_TOLERANCE_ANGSTROM,
  sub,
} from "./math";
import type {
  CrystalStructure,
  DisplayAtom,
  DisplayBond,
  DisplayStructure,
  Int3,
  PackingSettings,
  SourceBond,
  Vec3,
} from "./model";
import { applySymmetry, wrapFractional } from "./symmetry";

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
  s: CrystalStructure,
  p: PackingSettings,
): number => {
  const ops = p.scope === "asymmetric-unit" ? 1 : s.symmetryOperations.length;
  const cells =
    p.scope === "packing"
      ? (p.a.max - p.a.min + 1) *
        (p.b.max - p.b.min + 1) *
        (p.c.max - p.c.min + 1)
      : 1;
  return s.atoms.length * ops * cells;
};
const MAX_BOND_PAIR_CHECKS = 10_000_000;

function sourceComponents(
  structure: CrystalStructure,
  bonds: readonly SourceBond[],
): number[] {
  const parent = structure.atoms.map((_, i) => i);
  const find = (x: number): number =>
    parent[x] === x ? x : (parent[x] = find(parent[x]));
  const join = (a: number, b: number) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };
  bonds.forEach((b) => join(b.atomA, b.atomB));
  const ids = new Map<number, number>();
  return parent.map((_, i) => {
    const r = find(i);
    if (!ids.has(r)) ids.set(r, ids.size);
    return ids.get(r)!;
  });
}
export function inferSourceBonds(structure: CrystalStructure): SourceBond[] {
  const pairChecks =
    (structure.atoms.length * (structure.atoms.length - 1)) / 2;
  if (pairChecks > MAX_BOND_PAIR_CHECKS)
    throw new Error(
      `Automatic bond inference exceeds the ${MAX_BOND_PAIR_CHECKS.toLocaleString()} pair safety limit`,
    );
  const result = [...structure.explicitBonds];
  const seen = new Set(
    result.map((b) => [b.atomA, b.atomB].sort((a, b) => a - b).join("-")),
  );
  for (let i = 0; i < structure.atoms.length; i++)
    for (let j = i + 1; j < structure.atoms.length; j++) {
      const a = structure.atoms[i],
        b = structure.atoms[j];
      if (a.element === "H" && b.element === "H") continue;
      if (
        a.disorderAssembly &&
        a.disorderAssembly === b.disorderAssembly &&
        a.disorderGroup &&
        b.disorderGroup &&
        a.disorderGroup !== b.disorderGroup
      )
        continue;
      const key = `${i}-${j}`;
      if (seen.has(key)) continue;
      const d =
        structure.cell && a.fractional && b.fractional
          ? periodicDistance(a.fractional, b.fractional, structure.cell)
              .distance
          : norm(sub(a.cartesian, b.cartesian));
      if (
        d >= 0.4 &&
        d <=
          1.2 *
            (getElement(a.element).covalent + getElement(b.element).covalent)
      ) {
        seen.add(key);
        result.push({
          id: result.length,
          atomA: i,
          atomB: j,
          source: structure.sourceFormat === "pdb" ? "pdb" : "cif",
        });
      }
    }
  return result;
}
function equivalentSameSource(
  a: Vec3,
  b: Vec3,
  structure: CrystalStructure,
): boolean {
  return structure.cell
    ? periodicDistance(a, b, structure.cell).distance <
        POSITION_TOLERANCE_ANGSTROM
    : norm(sub(a, b)) < POSITION_TOLERANCE_ANGSTROM;
}
export function buildDisplayStructure(
  structure: CrystalStructure,
  packing: PackingSettings,
): DisplayStructure {
  if (
    ![packing.a, packing.b, packing.c].every(
      (r) =>
        Number.isInteger(r.min) &&
        Number.isInteger(r.max) &&
        r.min <= r.max &&
        r.min >= -10 &&
        r.max <= 10,
    )
  )
    throw new Error(
      "Packing ranges must be integers from -10 to 10 with minimum ≤ maximum",
    );
  const estimate = estimateAtomCount(structure, packing);
  if (estimate > 500000)
    throw new Error("Packing would exceed the 500,000 atom safety limit");
  const sourceBonds = inferSourceBonds(structure);
  const components = sourceComponents(structure, sourceBonds);
  const unitAtoms: Omit<DisplayAtom, "instanceId">[] = [];
  for (const atom of structure.atoms) {
    const ops =
      packing.scope === "asymmetric-unit"
        ? [structure.symmetryOperations[0]]
        : structure.symmetryOperations;
    const generated: Vec3[] = [];
    for (const op of ops) {
      let fractional = atom.fractional;
      if (fractional && packing.scope !== "asymmetric-unit")
        fractional = wrapFractional(applySymmetry(op, fractional));
      const cartesian =
        fractional && structure.cell
          ? matVec(structure.cell.fractionalToCartesian, fractional)
          : atom.cartesian;
      if (
        fractional &&
        generated.some((x) => equivalentSameSource(x, fractional!, structure))
      )
        continue;
      if (fractional) generated.push(fractional);
      unitAtoms.push({
        key: {
          sourceAtomId: atom.id,
          symmetryOperationId: op.id,
          cellOffset: [0, 0, 0],
        },
        sourceAtomId: atom.id,
        componentId: components[atom.id],
        element: atom.element,
        label: atom.label,
        fractional,
        cartesian,
        occupancy: atom.occupancy,
      });
    }
  }
  const atoms: DisplayAtom[] = [];
  const ranges =
    packing.scope === "packing"
      ? [packing.a, packing.b, packing.c]
      : [
          { min: 0, max: 0 },
          { min: 0, max: 0 },
          { min: 0, max: 0 },
        ];
  for (let i = ranges[0].min; i <= ranges[0].max; i++)
    for (let j = ranges[1].min; j <= ranges[1].max; j++)
      for (let k = ranges[2].min; k <= ranges[2].max; k++)
        for (const atom of unitAtoms) {
          const offset: Int3 = [i, j, k];
          const fractional = atom.fractional
            ? add(atom.fractional, offset)
            : undefined;
          const cartesian =
            fractional && structure.cell
              ? matVec(structure.cell.fractionalToCartesian, fractional)
              : atom.cartesian;
          atoms.push({
            ...atom,
            instanceId: atoms.length,
            key: { ...atom.key, cellOffset: offset },
            fractional,
            cartesian,
          });
        }
  const bonds = inferDisplayBonds(atoms, structure, sourceBonds);
  const xs = atoms.map((a) => a.cartesian[0]),
    ys = atoms.map((a) => a.cartesian[1]),
    zs = atoms.map((a) => a.cartesian[2]);
  const bounds = {
    min: [Math.min(...xs, 0), Math.min(...ys, 0), Math.min(...zs, 0)] as Vec3,
    max: [Math.max(...xs, 0), Math.max(...ys, 0), Math.max(...zs, 0)] as Vec3,
  };
  return {
    sourceStructureId: structure.id,
    cell: structure.cell,
    atoms,
    bonds,
    bounds,
    packing,
    warnings: structure.warnings,
  };
}
function inferDisplayBonds(
  atoms: readonly DisplayAtom[],
  structure: CrystalStructure,
  sourceBonds: readonly SourceBond[],
): DisplayBond[] {
  const bonds: DisplayBond[] = [];
  const seen = new Set<string>();
  const explicit = new Set(structure.explicitBonds);
  const atomByKey = new Map(
    atoms.map((atom) => [
      `${atom.sourceAtomId}:${atom.key.symmetryOperationId}:${atom.key.cellOffset.join(",")}`,
      atom,
    ]),
  );
  const addBond = (
    atomA: DisplayAtom,
    atomB: DisplayAtom,
    source: "explicit" | "inferred",
    order?: number,
    cellOffsetA: Int3 = [0, 0, 0],
    cellOffsetB: Int3 = [0, 0, 0],
  ) => {
    const key = `${atomA.instanceId}-${atomB.instanceId}:${cellOffsetA.join(",")}:${cellOffsetB.join(",")}`;
    if (seen.has(key)) return;
    seen.add(key);
    bonds.push({
      id: bonds.length,
      atomAInstanceId: atomA.instanceId,
      atomBInstanceId: atomB.instanceId,
      source,
      order,
      cellOffsetA,
      cellOffsetB,
    });
  };
  const operationById = new Map(
    structure.symmetryOperations.map((operation) => [operation.id, operation]),
  );
  const firstOperationId = structure.symmetryOperations[0]?.id ?? 0;

  for (const bond of sourceBonds) {
    const isExplicit = explicit.has(bond);
    const hasSiteSymmetry = !!(bond.symmetryA || bond.symmetryB);
    const candidates = atoms.filter(
      (atom) =>
        atom.sourceAtomId === bond.atomA &&
        (!hasSiteSymmetry ||
          atom.key.symmetryOperationId ===
            (bond.symmetryA?.operationId ?? firstOperationId)),
    );
    for (const atomA of candidates) {
      const operationId = hasSiteSymmetry
        ? (bond.symmetryB?.operationId ?? firstOperationId)
        : atomA.key.symmetryOperationId;
      const atomB = atomByKey.get(
        `${bond.atomB}:${operationId}:${atomA.key.cellOffset.join(",")}`,
      );
      if (!atomB) continue;
      let offsetA: Int3 = [0, 0, 0];
      let offsetB: Int3 = [0, 0, 0];
      if (hasSiteSymmetry && structure.cell) {
        const endpointOffset = (
          sourceAtomId: number,
          endpointOperationId: number,
          siteOffset: Int3,
        ): Int3 => {
          const sourceAtom = structure.atoms[sourceAtomId];
          const operation = operationById.get(endpointOperationId);
          if (!sourceAtom.fractional || !operation) return siteOffset;
          const raw = applySymmetry(operation, sourceAtom.fractional);
          const wrapped = wrapFractional(raw);
          return [
            Math.round(raw[0] - wrapped[0]) + siteOffset[0],
            Math.round(raw[1] - wrapped[1]) + siteOffset[1],
            Math.round(raw[2] - wrapped[2]) + siteOffset[2],
          ];
        };
        offsetA = endpointOffset(
          bond.atomA,
          bond.symmetryA?.operationId ?? firstOperationId,
          bond.symmetryA?.cellOffset ?? [0, 0, 0],
        );
        offsetB = endpointOffset(
          bond.atomB,
          bond.symmetryB?.operationId ?? firstOperationId,
          bond.symmetryB?.cellOffset ?? [0, 0, 0],
        );
      } else if (
        !isExplicit &&
        structure.cell &&
        atomA.fractional &&
        atomB.fractional
      ) {
        const shift = periodicDistance(
          atomA.fractional,
          atomB.fractional,
          structure.cell,
        ).latticeShift;
        offsetB = [-shift[0] || 0, -shift[1] || 0, -shift[2] || 0];
      }
      addBond(
        atomA,
        atomB,
        isExplicit ? "explicit" : "inferred",
        bond.order,
        offsetA,
        offsetB,
      );
    }
  }

  const maxRadius = Math.max(
    ...atoms.map((atom) => getElement(atom.element).covalent),
    0.77,
  );
  const width = Math.max(2, 2.4 * maxRadius);
  const buckets = new Map<string, number[]>();
  const bucketKey = (point: Vec3) =>
    `${Math.floor(point[0] / width)},${Math.floor(point[1] / width)},${Math.floor(point[2] / width)}`;
  for (const [index, atom] of atoms.entries()) {
    const key = bucketKey(atom.cartesian);
    buckets.set(key, [...(buckets.get(key) ?? []), index]);
  }
  for (let i = 0; i < atoms.length; i++) {
    const atomA = atoms[i];
    const base = atomA.cartesian.map((value) => Math.floor(value / width));
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++)
          for (const j of buckets.get(
            `${base[0] + x},${base[1] + y},${base[2] + z}`,
          ) ?? []) {
            if (j <= i) continue;
            const atomB = atoms[j];
            const distance = norm(sub(atomA.cartesian, atomB.cartesian));
            if (
              distance >= 0.4 &&
              !(atomA.element === "H" && atomB.element === "H") &&
              distance <=
                1.2 *
                  (getElement(atomA.element).covalent +
                    getElement(atomB.element).covalent)
            )
              addBond(atomA, atomB, "inferred");
          }
  }
  return bonds;
}
