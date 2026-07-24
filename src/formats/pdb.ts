import { createCell, matVec } from "../core/math";
import { inferElementFromLabel, normalizeElement } from "../core/elements";
import { MAX_SOURCE_BONDS } from "../core/limits";
import {
  identitySymmetry,
  type CrystalStructure,
  type Diagnostic,
  type SourceAtom,
  type SourceBond,
} from "../core/model";

interface ParsedPdbAtom {
  atom: SourceAtom;
  serial: number;
}

const MAX_PDB_LINE_LENGTH = 1_024;
const MAX_PDB_RECORDS = 250_000;
export const MAX_CONECT_REFERENCES = 1_000_000;

function* pdbLines(text: string): Generator<string> {
  let start = 0;
  let recordCount = 0;
  while (start <= text.length) {
    if (++recordCount > MAX_PDB_RECORDS)
      throw new Error(
        `PDB exceeds the ${MAX_PDB_RECORDS.toLocaleString()}-record safety limit`,
      );
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const lineEnd = end > start && text[end - 1] === "\r" ? end - 1 : end;
    if (lineEnd - start > MAX_PDB_LINE_LENGTH)
      throw new Error(
        `PDB line exceeds the ${MAX_PDB_LINE_LENGTH.toLocaleString()}-character safety limit`,
      );
    yield text.slice(start, lineEnd);
    if (newline === -1) break;
    start = newline + 1;
  }
}

export function pdbModelCount(text: string): number {
  let count = 0;
  for (const line of pdbLines(text)) if (line.startsWith("MODEL ")) count++;
  return count || 1;
}
export function readPdb(
  text: string,
  filename?: string,
  modelIndex = 1,
): CrystalStructure {
  const modelCount = pdbModelCount(text);
  let currentModel = modelCount === 1 ? 1 : 0;
  let inModel = modelCount === 1;
  let cell;
  let sgName;
  const warnings: Diagnostic[] = [];
  const groups = new Map<string, ParsedPdbAtom[]>();
  let candidateCount = 0;
  for (const line of pdbLines(text)) {
    const rec = line.slice(0, 6).trim();
    if (rec === "MODEL") {
      currentModel = Number(line.slice(10, 14).trim()) || currentModel + 1;
      inModel = currentModel === modelIndex;
      continue;
    }
    if (rec === "ENDMDL") {
      inModel = false;
      continue;
    }
    if (rec === "CRYST1") {
      try {
        cell = createCell(
          Number(line.slice(6, 15)),
          Number(line.slice(15, 24)),
          Number(line.slice(24, 33)),
          Number(line.slice(33, 40)),
          Number(line.slice(40, 47)),
          Number(line.slice(47, 54)),
        );
        sgName = line.slice(55, 66).trim() || undefined;
      } catch {
        warnings.push({
          severity: "warning",
          category: "source",
          message: "Invalid CRYST1 record was ignored",
        });
      }
      continue;
    }
    if (rec === "CONECT") continue;
    if (!inModel) continue;
    if (rec !== "ATOM" && rec !== "HETATM") continue;
    const serial = Number(line.slice(6, 11));
    const atomName = line.slice(12, 16).trim();
    const altLoc = line.slice(16, 17).trim();
    const residueName = line.slice(17, 20).trim();
    const chain = line.slice(21, 22).trim();
    const sequence = Number(line.slice(22, 26));
    const cartesian = [
      Number(line.slice(30, 38)),
      Number(line.slice(38, 46)),
      Number(line.slice(46, 54)),
    ] as const;
    if (!cartesian.every(Number.isFinite))
      throw new Error(`Invalid PDB coordinates near serial ${serial}`);
    const rawElement = line.slice(76, 78).trim();
    const element = rawElement
      ? normalizeElement(rawElement)
      : inferElementFromLabel(atomName.replace(/^\d/, ""));
    const occupancyField = line.slice(54, 60).trim();
    const occupancy = occupancyField === "" ? 1 : Number(occupancyField);
    if (!Number.isFinite(occupancy))
      throw new Error(`Invalid PDB occupancy near serial ${serial}`);
    const bIsoField = line.slice(60, 66).trim();
    const bIso = bIsoField === "" ? undefined : Number(bIsoField);
    const identity = `${chain}|${sequence}|${residueName}|${atomName}`;
    if (++candidateCount > 20_000)
      throw new Error("PDB exceeds the 20,000 source-atom safety limit");
    const candidate = {
      serial,
      atom: {
        id: 0,
        sourceIndex: 0,
        label: atomName || `A${serial}`,
        element,
        cartesian,
        fractional: cell
          ? matVec(cell.cartesianToFractional, cartesian)
          : undefined,
        occupancy,
        altLoc: altLoc || undefined,
        residue: { name: residueName, sequence, chain },
        bIso,
      },
    };
    const group = groups.get(identity);
    if (group) group.push(candidate);
    else groups.set(identity, [candidate]);
  }
  const chosen: ParsedPdbAtom[] = [];
  for (const group of groups.values()) {
    let best = group[0];
    for (let i = 1; i < group.length; i++)
      if (compareAlternateLocations(group[i], best) < 0) best = group[i];
    chosen.push(best);
  }
  if (chosen.length < candidateCount)
    warnings.push({
      severity: "warning",
      category: "source",
      message:
        "Alternate locations were resolved by occupancy and deterministic tie-breaking",
    });
  const atoms = chosen.map((a, id) => ({ ...a.atom, id, sourceIndex: id }));
  const serialToId = new Map(chosen.map((a, id) => [a.serial, id]));
  const bondSet = new Set<string>();
  const bonds: SourceBond[] = [];
  let bondModel = modelCount === 1 ? 1 : 0;
  let bondInModel = modelCount === 1;
  let bondInsideModelRecord = false;
  let conectReferences = 0;
  for (const line of pdbLines(text)) {
    const rec = line.slice(0, 6).trim();
    if (rec === "MODEL") {
      bondModel = Number(line.slice(10, 14).trim()) || bondModel + 1;
      bondInModel = bondModel === modelIndex;
      bondInsideModelRecord = true;
      continue;
    }
    if (rec === "ENDMDL") {
      bondInModel = false;
      bondInsideModelRecord = false;
      continue;
    }
    if (rec !== "CONECT" || (bondInsideModelRecord && !bondInModel)) continue;
    const from = serialToId.get(Number(line.slice(6, 11)));
    for (let i = 11; i + 5 <= line.length; i += 5) {
      if (conectReferences >= MAX_CONECT_REFERENCES)
        throw new Error(
          `PDB CONECT records exceed the ${MAX_CONECT_REFERENCES.toLocaleString()}-reference processing safety limit`,
        );
      conectReferences++;
      if (from === undefined) continue;
      const to = serialToId.get(Number(line.slice(i, i + 5)));
      if (to === undefined || to === from) continue;
      const atomA = Math.min(from, to);
      const atomB = Math.max(from, to);
      const key = `${atomA}-${atomB}`;
      if (bondSet.has(key)) continue;
      if (bondSet.size >= MAX_SOURCE_BONDS || bonds.length >= MAX_SOURCE_BONDS)
        throw new Error(
          `PDB CONECT records exceed the ${MAX_SOURCE_BONDS.toLocaleString()} source-bond safety limit`,
        );
      bondSet.add(key);
      bonds.push({
        id: bonds.length,
        atomA,
        atomB,
        source: "pdb",
      });
    }
  }
  if (cell)
    warnings.push({
      severity: "warning",
      category: "display",
      message: "PDB CRYST1 packing uses identity-only symmetry",
    });
  return {
    id: `pdb-${crypto.randomUUID()}`,
    metadata: {
      title: filename ?? "PDB structure",
      filename,
      modelIndex,
      modelCount,
    },
    sourceFormat: "pdb",
    cell,
    spaceGroup: cell
      ? { name: sgName, operationsSource: "identity-fallback" }
      : undefined,
    symmetryOperations: [identitySymmetry()],
    atoms,
    explicitBonds: bonds,
    warnings,
  };
}
const altRank = (v?: string) => (!v ? 0 : v === "A" ? 1 : 2);
const compareAlternateLocations = (a: ParsedPdbAtom, b: ParsedPdbAtom) =>
  b.atom.occupancy - a.atom.occupancy ||
  altRank(a.atom.altLoc) - altRank(b.atom.altLoc) ||
  String(a.atom.altLoc).localeCompare(String(b.atom.altLoc));

export function writePdb(
  atoms: readonly SourceAtom[],
  bonds: readonly SourceBond[],
  cell?: ReturnType<typeof createCell>,
): string {
  if (atoms.length > 99999)
    throw new Error("PDB export supports at most 99,999 atoms");
  const lines: string[] = [];
  if (cell)
    lines.push(
      `CRYST1${cell.a.toFixed(3).padStart(9)}${cell.b.toFixed(3).padStart(9)}${cell.c.toFixed(3).padStart(9)}${cell.alphaDeg.toFixed(2).padStart(7)}${cell.betaDeg.toFixed(2).padStart(7)}${cell.gammaDeg.toFixed(2).padStart(7)} P 1        1`,
    );
  atoms.forEach((a, i) => {
    const s = i + 1;
    lines.push(
      `${"HETATM"}${String(s).padStart(5)} ${a.label.slice(0, 4).padEnd(4)} ${"MOL"} ${"A"}${String(1).padStart(4)}    ${a.cartesian[0].toFixed(3).padStart(8)}${a.cartesian[1].toFixed(3).padStart(8)}${a.cartesian[2].toFixed(3).padStart(8)}${a.occupancy.toFixed(2).padStart(6)}${(a.bIso ?? 0).toFixed(2).padStart(6)}          ${a.element.padStart(2)}`,
    );
  });
  for (const b of bonds)
    lines.push(
      `CONECT${String(b.atomA + 1).padStart(5)}${String(b.atomB + 1).padStart(5)}`,
    );
  return lines.concat("END").join("\n") + "\n";
}
