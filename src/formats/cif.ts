import { createCell, matVec } from "../core/math";
import { inferElementFromLabel, normalizeElement } from "../core/elements";
import {
  deduplicateOperations,
  parseSymmetryOperation,
} from "../core/symmetry";
import {
  identitySymmetry,
  type CrystalStructure,
  type Diagnostic,
  type SourceAtom,
  type SourceBond,
  type SymmetryOperation,
} from "../core/model";

export interface CifToken {
  readonly value: string;
  readonly line: number;
  readonly column: number;
}
export interface CifBlock {
  readonly name: string;
  readonly scalars: Map<string, CifToken>;
  readonly loops: readonly {
    tags: readonly CifToken[];
    values: readonly CifToken[];
  }[];
  readonly warnings: readonly Diagnostic[];
}
export class CifError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly column: number,
  ) {
    super(`${message} at ${line}:${column}`);
  }
}

const MAX_CIF_TOKENS = 250_000;
const MAX_SOURCE_ATOMS = 20_000;
const MAX_SYMMETRY_OPERATIONS = 512;

export function tokenizeCif(text: string): CifToken[] {
  const out: CifToken[] = [];
  let i = 0,
    line = 1,
    column = 1;
  const advance = (c: string) => {
    if (c === "\n") {
      line++;
      column = 1;
    } else column++;
    i++;
  };
  while (i < text.length) {
    if (out.length >= MAX_CIF_TOKENS)
      throw new Error(
        `CIF exceeds the ${MAX_CIF_TOKENS.toLocaleString()} token safety limit`,
      );
    const c = text[i];
    if (/\s/.test(c)) {
      advance(c);
      continue;
    }
    if (c === "#") {
      while (i < text.length && text[i] !== "\n") advance(text[i]);
      continue;
    }
    const sl = line,
      sc = column;
    if (c === ";" && column === 1) {
      advance(c);
      let value = "";
      if (text[i] === "\r") advance(text[i]);
      if (text[i] === "\n") advance(text[i]);
      while (i < text.length) {
        if (column === 1 && text[i] === ";") {
          advance(text[i]);
          while (i < text.length && text[i] !== "\n") advance(text[i]);
          break;
        }
        value += text[i];
        advance(text[i]);
      }
      out.push({
        value: value.replace(/\r\n/g, "\n").replace(/\n$/, ""),
        line: sl,
        column: sc,
      });
      continue;
    }
    if (c === "'" || c === '"') {
      const quote = c;
      advance(c);
      let value = "";
      while (i < text.length) {
        if (
          text[i] === quote &&
          (i + 1 === text.length || /\s|#/.test(text[i + 1]))
        ) {
          advance(text[i]);
          break;
        }
        value += text[i];
        advance(text[i]);
      }
      out.push({ value, line: sl, column: sc });
      continue;
    }
    let value = "";
    while (i < text.length && !/\s/.test(text[i]) && text[i] !== "#") {
      value += text[i];
      advance(text[i]);
    }
    out.push({ value, line: sl, column: sc });
    if (text[i] === "#")
      while (i < text.length && text[i] !== "\n") advance(text[i]);
  }
  return out;
}

export function parseCif(text: string): CifBlock[] {
  const tokens = tokenizeCif(text);
  const blocks: CifBlock[] = [];
  let i = 0,
    current:
      | {
          name: string;
          scalars: Map<string, CifToken>;
          loops: { tags: CifToken[]; values: CifToken[] }[];
          warnings: Diagnostic[];
        }
      | undefined;
  while (i < tokens.length) {
    const token = tokens[i],
      lower = token.value.toLowerCase();
    if (lower.startsWith("data_")) {
      current = {
        name: token.value.slice(5) || "unnamed",
        scalars: new Map(),
        loops: [],
        warnings: [],
      };
      blocks.push(current);
      i++;
      continue;
    }
    if (!current)
      throw new CifError(
        "Content appears before a data_ block",
        token.line,
        token.column,
      );
    if (lower.startsWith("save_")) {
      current.warnings.push({
        severity: "warning",
        category: "parser",
        message: "save_ frames are tokenized but ignored",
        line: token.line,
        column: token.column,
      });
      i++;
      continue;
    }
    if (lower === "loop_") {
      i++;
      const tags: CifToken[] = [];
      while (i < tokens.length && tokens[i].value.startsWith("_"))
        tags.push(tokens[i++]);
      if (tags.length === 0)
        throw new CifError("loop_ has no tags", token.line, token.column);
      const values: CifToken[] = [];
      while (i < tokens.length) {
        const v = tokens[i],
          l = v.value.toLowerCase();
        if (
          l.startsWith("data_") ||
          l === "loop_" ||
          l === "stop_" ||
          v.value.startsWith("_") ||
          l.startsWith("save_")
        )
          break;
        values.push(v);
        i++;
      }
      if (values.length % tags.length !== 0) {
        const v = values.at(-1) ?? token;
        throw new CifError(
          `Loop has ${values.length} values for ${tags.length} tags`,
          v.line,
          v.column,
        );
      }
      current.loops.push({ tags, values });
      if (tokens[i]?.value.toLowerCase() === "stop_") i++;
      continue;
    }
    if (token.value.startsWith("_")) {
      const value = tokens[i + 1];
      if (!value)
        throw new CifError(
          `Missing value for ${token.value}`,
          token.line,
          token.column,
        );
      current.scalars.set(lower, value);
      i += 2;
      continue;
    }
    i++;
  }
  return blocks;
}

const missing = (v?: string) =>
  v === undefined || v.trim() === "" || v === "." || v === "?";
const optionalText = (v?: string): string | undefined =>
  missing(v) ? undefined : v!.trim();
export function cifNumber(value: string | undefined): number | undefined {
  if (missing(value)) return undefined;
  const cleaned = value!.replace(/\((\d+)\)(?=e[+-]?\d+$|$)/i, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n))
    throw new Error(`Invalid numeric CIF value: ${value}`);
  return n;
}
const scalar = (b: CifBlock, ...names: string[]) => {
  for (const n of names) {
    const v = b.scalars.get(n.toLowerCase());
    if (v) return v.value;
  }
  return undefined;
};
function loopRows(block: CifBlock, prefix: string): Record<string, string>[] {
  for (const loop of block.loops) {
    const names = loop.tags.map((t) => t.value.toLowerCase());
    if (names.some((n) => n.startsWith(prefix))) {
      const rows: Record<string, string>[] = [];
      for (let i = 0; i < loop.values.length; i += names.length) {
        const row: Record<string, string> = {};
        names.forEach((n, j) => (row[n] = loop.values[i + j].value));
        rows.push(row);
      }
      return rows;
    }
  }
  return [];
}
const valueOf = (row: Record<string, string>, ...names: string[]) =>
  names.map((n) => row[n.toLowerCase()]).find((v) => v !== undefined);
export function usableCifBlocks(text: string): string[] {
  return parseCif(text)
    .filter((b) =>
      loopRows(b, "_atom_site_").some((r) =>
        ["_atom_site_fract_x", "_atom_site_cartn_x"].some(
          (k) => !missing(r[k]),
        ),
      ),
    )
    .map((b) => b.name);
}

export function readCif(
  text: string,
  filename?: string,
  blockName?: string,
): CrystalStructure {
  const blocks = parseCif(text);
  const usable = blocks.filter((b) =>
    loopRows(b, "_atom_site_").some(
      (r) =>
        !missing(r["_atom_site_fract_x"]) || !missing(r["_atom_site_cartn_x"]),
    ),
  );
  if (!usable.length)
    throw new Error("No CIF data block contains usable atom coordinates");
  const block = blockName
    ? usable.find((b) => b.name === blockName)
    : usable[0];
  if (!block) throw new Error(`CIF block '${blockName}' was not found`);
  const warnings: Diagnostic[] = [...block.warnings];
  let cell;
  const params = [
    "_cell_length_a",
    "_cell_length_b",
    "_cell_length_c",
    "_cell_angle_alpha",
    "_cell_angle_beta",
    "_cell_angle_gamma",
  ].map((k) => cifNumber(scalar(block, k)));
  if (params.every((v) => v !== undefined))
    cell = createCell(
      ...(params as [number, number, number, number, number, number]),
    );
  else if (params.some((v) => v !== undefined))
    warnings.push({
      severity: "warning",
      category: "source",
      message: "Incomplete unit-cell parameters were ignored",
    });
  const rows = loopRows(block, "_atom_site_");
  if (rows.length > MAX_SOURCE_ATOMS)
    throw new Error(
      `Structure exceeds the ${MAX_SOURCE_ATOMS.toLocaleString()} source-atom safety limit`,
    );
  const atoms: SourceAtom[] = [];
  for (const row of rows) {
    const label = valueOf(row, "_atom_site_label") ?? `A${atoms.length + 1}`;
    const rawElement = valueOf(row, "_atom_site_type_symbol");
    const element = rawElement
      ? normalizeElement(rawElement)
      : inferElementFromLabel(label);
    if (element === "X")
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Unknown element for atom ${label}`,
      });
    const fx = cifNumber(valueOf(row, "_atom_site_fract_x")),
      fy = cifNumber(valueOf(row, "_atom_site_fract_y")),
      fz = cifNumber(valueOf(row, "_atom_site_fract_z"));
    const cx = cifNumber(valueOf(row, "_atom_site_cartn_x")),
      cy = cifNumber(valueOf(row, "_atom_site_cartn_y")),
      cz = cifNumber(valueOf(row, "_atom_site_cartn_z"));
    let fractional, cartesian;
    if (fx !== undefined && fy !== undefined && fz !== undefined) {
      if (!cell)
        throw new Error(
          `Fractional atom ${label} requires a complete valid cell`,
        );
      fractional = [fx, fy, fz] as const;
      cartesian = matVec(cell.fractionalToCartesian, fractional);
    } else if (cx !== undefined && cy !== undefined && cz !== undefined) {
      cartesian = [cx, cy, cz] as const;
      fractional = cell
        ? matVec(cell.cartesianToFractional, cartesian)
        : undefined;
    } else continue;
    const occupancy = cifNumber(valueOf(row, "_atom_site_occupancy")) ?? 1;
    if (occupancy !== 1)
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Partial occupancy retained for ${label}`,
      });
    atoms.push({
      id: atoms.length,
      sourceIndex: atoms.length,
      label,
      element,
      fractional,
      cartesian,
      occupancy,
      formalCharge: cifNumber(valueOf(row, "_atom_site_charge")),
      disorderAssembly: optionalText(
        valueOf(row, "_atom_site_disorder_assembly"),
      ),
      disorderGroup: optionalText(valueOf(row, "_atom_site_disorder_group")),
      bIso: cifNumber(
        valueOf(row, "_atom_site_b_iso_or_equiv", "_atom_site_u_iso_or_equiv"),
      ),
    });
  }
  const modernOperationRows = loopRows(block, "_space_group_symop_");
  const legacyOperationRows = loopRows(block, "_symmetry_equiv_");
  if (
    modernOperationRows.length + legacyOperationRows.length >
    MAX_SYMMETRY_OPERATIONS
  )
    throw new Error(
      `CIF exceeds the ${MAX_SYMMETRY_OPERATIONS} symmetry-operation safety limit`,
    );
  const hasDeclaredIds = modernOperationRows.some(
    (row) => row["_space_group_symop_id"] !== undefined,
  );
  const usedOrdinals = new Set<number>();
  const operationInputs: { expression: string; sourceOrdinal: number }[] = [];
  const addOperation = (
    row: Record<string, string>,
    expressionTag: string,
    fallbackOrdinal: number,
    declaredIdTag?: string,
  ) => {
    const expression = valueOf(row, expressionTag);
    if (!expression || missing(expression)) return;
    const rawId = declaredIdTag ? valueOf(row, declaredIdTag) : undefined;
    let sourceOrdinal = fallbackOrdinal;
    if (rawId !== undefined && !missing(rawId)) {
      const declared = Number(rawId);
      if (!Number.isInteger(declared) || declared <= 0) {
        warnings.push({
          severity: "warning",
          category: "source",
          message: `Ignored symmetry operation '${expression}' with invalid declared ID '${rawId}'`,
        });
        return;
      }
      sourceOrdinal = declared;
    }
    if (usedOrdinals.has(sourceOrdinal)) {
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Ignored duplicate symmetry operation ID ${sourceOrdinal}`,
      });
      return;
    }
    usedOrdinals.add(sourceOrdinal);
    operationInputs.push({ expression, sourceOrdinal });
  };
  modernOperationRows.forEach((row, index) =>
    addOperation(
      row,
      "_space_group_symop_operation_xyz",
      index + 1,
      hasDeclaredIds ? "_space_group_symop_id" : undefined,
    ),
  );
  legacyOperationRows.forEach((row, index) =>
    addOperation(
      row,
      "_symmetry_equiv_pos_as_xyz",
      modernOperationRows.length + index + 1,
    ),
  );
  const valid = [];
  for (const { expression, sourceOrdinal } of operationInputs)
    try {
      valid.push(parseSymmetryOperation(expression, sourceOrdinal - 1, cell));
    } catch (e) {
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Invalid symmetry operation '${expression}': ${(e as Error).message}`,
      });
    }
  const symmetryOperations = valid.length
    ? deduplicateOperations(valid)
    : [identitySymmetry()];
  if (!valid.length)
    warnings.push({
      severity: "warning",
      category: "display",
      message:
        "No valid explicit symmetry operations; identity-only expansion is active",
    });
  const labelMap = new Map<string, number[]>();
  for (const atom of atoms) {
    const ids = labelMap.get(atom.label);
    if (ids) ids.push(atom.id);
    else labelMap.set(atom.label, [atom.id]);
  }
  const bonds: SourceBond[] = [];
  for (const row of loopRows(block, "_geom_bond_")) {
    const a = valueOf(row, "_geom_bond_atom_site_label_1"),
      b = valueOf(row, "_geom_bond_atom_site_label_2");
    const aa = a ? labelMap.get(a) : undefined,
      bb = b ? labelMap.get(b) : undefined;
    if (aa?.length === 1 && bb?.length === 1) {
      try {
        bonds.push({
          id: bonds.length,
          atomA: aa[0],
          atomB: bb[0],
          order: parseBondOrder(valueOf(row, "_geom_bond_type")),
          source: "cif",
          symmetryA: parseBondSiteSymmetry(
            valueOf(row, "_geom_bond_site_symmetry_1"),
            symmetryOperations,
          ),
          symmetryB: parseBondSiteSymmetry(
            valueOf(row, "_geom_bond_site_symmetry_2"),
            symmetryOperations,
          ),
          reportedDistance: cifNumber(valueOf(row, "_geom_bond_distance")),
        });
      } catch (error) {
        warnings.push({
          severity: "warning",
          category: "source",
          message: `Ignored CIF bond ${a}–${b}: ${(error as Error).message}`,
        });
      }
    } else
      warnings.push({
        severity: "warning",
        category: "source",
        message: `Ignored ambiguous CIF bond ${a ?? "?"}–${b ?? "?"}`,
      });
  }
  const sgName = scalar(
    block,
    "_space_group_name_h-m_alt",
    "_symmetry_space_group_name_h-m",
  );
  const sgNumber = cifNumber(
    scalar(block, "_space_group_it_number", "_symmetry_int_tables_number"),
  );
  return {
    id: `cif-${crypto.randomUUID()}`,
    metadata: {
      title:
        scalar(block, "_chemical_name_common", "_chemical_name_systematic") ??
        block.name,
      filename,
      formula: scalar(block, "_chemical_formula_sum"),
    },
    sourceFormat: "cif",
    sourceBlock: block.name,
    cell,
    spaceGroup:
      sgName || sgNumber || cell
        ? {
            name: sgName,
            internationalNumber: sgNumber,
            operationsSource: valid.length ? "explicit" : "identity-fallback",
          }
        : undefined,
    symmetryOperations,
    atoms,
    explicitBonds: bonds,
    warnings,
  };
}
function parseBondSiteSymmetry(
  value: string | undefined,
  operations: readonly SymmetryOperation[],
) {
  if (!value || missing(value)) return undefined;
  const match = value.match(/^(\d+)(?:_([0-9])([0-9])([0-9]))?$/);
  if (!match) throw new Error(`Invalid CIF bond symmetry code: ${value}`);
  const operationOrdinal = Number(match[1]);
  const operation = operations.find(
    (candidate) =>
      candidate.sourceOrdinal === operationOrdinal ||
      candidate.sourceOrdinalAliases.includes(operationOrdinal),
  );
  if (!operation)
    throw new Error(`CIF bond symmetry operation is out of range: ${value}`);
  return {
    operationOrdinal,
    cellOffset: match[2]
      ? ([
          Number(match[2]) - 5,
          Number(match[3]) - 5,
          Number(match[4]) - 5,
        ] as const)
      : ([0, 0, 0] as const),
  };
}

function parseBondOrder(value?: string): number | undefined {
  if (!value || missing(value)) return undefined;
  const n = Number(value);
  if (Number.isFinite(n)) return n;
  return {
    s: 1,
    sing: 1,
    single: 1,
    d: 2,
    doub: 2,
    double: 2,
    t: 3,
    trip: 3,
    triple: 3,
    arom: 1.5,
  }[value.toLowerCase()];
}
