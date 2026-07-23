import { normalizeElement } from "../core/elements";
import { identitySymmetry, type CrystalStructure } from "../core/model";
export function readXyz(text: string, filename?: string): CrystalStructure {
  const lines = text.replace(/\r/g, "").split("\n");
  const count = Number(lines[0]?.trim());
  if (!Number.isInteger(count) || count < 0)
    throw new Error("XYZ first line must be a nonnegative atom count");
  if (count > 20_000)
    throw new Error("XYZ exceeds the 20,000 source-atom safety limit");
  if (lines.length < count + 2)
    throw new Error(`XYZ declares ${count} atoms but contains fewer rows`);
  let extra = false;
  const atoms = [];
  for (let i = 0; i < count; i++) {
    const p = lines[i + 2]?.trim().split(/\s+/) ?? [];
    if (p.length < 4) throw new Error(`Invalid XYZ atom row ${i + 3}`);
    if (p.length > 4) extra = true;
    const cartesian = [Number(p[1]), Number(p[2]), Number(p[3])] as const;
    if (!cartesian.every(Number.isFinite))
      throw new Error(`Invalid XYZ coordinates on row ${i + 3}`);
    atoms.push({
      id: i,
      sourceIndex: i,
      label: `${p[0]}${i + 1}`,
      element: normalizeElement(p[0]),
      cartesian,
      occupancy: 1,
    });
  }
  const trailing = lines.slice(count + 2).some((l) => l.trim());
  if (trailing)
    throw new Error(`XYZ declares ${count} atoms but contains extra atom rows`);
  return {
    id: `xyz-${crypto.randomUUID()}`,
    metadata: {
      title: lines[1]?.trim() || filename || "XYZ structure",
      filename,
    },
    sourceFormat: "xyz",
    symmetryOperations: [identitySymmetry()],
    atoms,
    explicitBonds: [],
    warnings: extra
      ? [
          {
            severity: "warning",
            category: "parser",
            message: "Extra XYZ columns were ignored",
          },
        ]
      : [],
  };
}
export function writeXyz(
  atoms: readonly {
    element: string;
    cartesian: readonly [number, number, number];
  }[],
  comment = "Visible atoms exported by Open Crystal Viewer",
): string {
  return `${atoms.length}\n${comment}\n${atoms.map((a) => `${a.element} ${a.cartesian.map((v) => v.toFixed(6)).join(" ")}`).join("\n")}\n`;
}
