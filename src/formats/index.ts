import type {
  CrystalStructure,
  DisplayStructure,
  FileFormat,
} from "../core/model";
import { readCif } from "./cif";
import { readPdb } from "./pdb";
import { readXyz, writeXyz } from "./xyz";
export const detectFormat = (filename: string, text: string): FileFormat => {
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "cif") return "cif";
  if (ext === "pdb" || ext === "ent") return "pdb";
  if (ext === "xyz") return "xyz";
  if (/(^|\n)\s*data_/i.test(text)) return "cif";
  if (/^(ATOM {2}|HETATM|CRYST1|MODEL )/m.test(text)) return "pdb";
  if (/^\s*\d+\s*\n/.test(text)) return "xyz";
  throw new Error("Could not detect CIF, PDB, or XYZ format");
};
export const loadStructure = (
  text: string,
  filename: string,
  format = detectFormat(filename, text),
  choice?: string | number,
): CrystalStructure =>
  format === "cif"
    ? readCif(text, filename, typeof choice === "string" ? choice : undefined)
    : format === "pdb"
      ? readPdb(text, filename, typeof choice === "number" ? choice : 1)
      : readXyz(text, filename);
const quote = (s: string) => (/\s|#/.test(s) ? `'${s.replace(/'/g, "")}'` : s);
export function writeSourceCif(s: CrystalStructure): string {
  const lines = [
    `data_${s.sourceBlock ?? "open_crystal_viewer"}`,
    `_chemical_name_common ${quote(s.metadata.title)}`,
  ];
  if (s.cell)
    lines.push(
      `_cell_length_a ${s.cell.a}`,
      `_cell_length_b ${s.cell.b}`,
      `_cell_length_c ${s.cell.c}`,
      `_cell_angle_alpha ${s.cell.alphaDeg}`,
      `_cell_angle_beta ${s.cell.betaDeg}`,
      `_cell_angle_gamma ${s.cell.gammaDeg}`,
    );
  lines.push(
    "loop_",
    "_space_group_symop_id",
    "_space_group_symop_operation_xyz",
    ...s.symmetryOperations.flatMap((op, i) => [
      `${i + 1} '${op.sourceExpression}'`,
    ]),
  );
  lines.push(
    "loop_",
    "_atom_site_label",
    "_atom_site_type_symbol",
    s.cell ? "_atom_site_fract_x" : "_atom_site_cartn_x",
    s.cell ? "_atom_site_fract_y" : "_atom_site_cartn_y",
    s.cell ? "_atom_site_fract_z" : "_atom_site_cartn_z",
    "_atom_site_occupancy",
  );
  for (const a of s.atoms) {
    const p = s.cell ? a.fractional : a.cartesian;
    if (p)
      lines.push(
        `${quote(a.label)} ${a.element} ${p.map((v) => v.toFixed(8)).join(" ")} ${a.occupancy}`,
      );
  }
  return lines.join("\n") + "\n";
}
export function writeExpandedCif(
  s: CrystalStructure,
  d: DisplayStructure,
): string {
  if (!s.cell) throw new Error("Expanded CIF requires a unit cell");
  const ranges = [d.packing.a, d.packing.b, d.packing.c];
  if (d.packing.scope === "packing" && !ranges.every((r) => r.max >= r.min))
    throw new Error("Expanded CIF requires contiguous ranges");
  const counts = ranges.map((r) =>
    d.packing.scope === "packing" ? r.max - r.min + 1 : 1,
  );
  const cell = {
    a: s.cell.a * counts[0],
    b: s.cell.b * counts[1],
    c: s.cell.c * counts[2],
  };
  const lines = [
    "data_expanded_p1",
    `_cell_length_a ${cell.a}`,
    `_cell_length_b ${cell.b}`,
    `_cell_length_c ${cell.c}`,
    `_cell_angle_alpha ${s.cell.alphaDeg}`,
    `_cell_angle_beta ${s.cell.betaDeg}`,
    `_cell_angle_gamma ${s.cell.gammaDeg}`,
    "_space_group_name_H-M_alt 'P 1'",
    "loop_",
    "_space_group_symop_operation_xyz",
    "'x,y,z'",
    "loop_",
    "_atom_site_label",
    "_atom_site_type_symbol",
    "_atom_site_fract_x",
    "_atom_site_fract_y",
    "_atom_site_fract_z",
    "_atom_site_occupancy",
  ];
  d.atoms.forEach((a, i) => {
    if (!a.fractional) return;
    const f = a.fractional.map((v, k) => (v - ranges[k].min) / counts[k]);
    lines.push(
      `${a.label}_${i + 1} ${a.element} ${f.map((v) => v.toFixed(8)).join(" ")} ${a.occupancy}`,
    );
  });
  return lines.join("\n") + "\n";
}
export const writeDisplayXyz = (d: DisplayStructure) =>
  writeXyz(
    d.atoms,
    `Visible ${d.packing.scope} atoms exported by Open Crystal Viewer`,
  );
export function downloadText(name: string, text: string, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}
