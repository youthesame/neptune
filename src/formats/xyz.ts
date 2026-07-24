import { normalizeElement } from "../core/elements";
import { identitySymmetry, type CrystalStructure } from "../core/model";

const MAX_XYZ_ATOMS = 20_000;
const MAX_XYZ_LINE_LENGTH = 1_024;
const MAX_XYZ_LINES = 25_000;
const MAX_XYZ_BLANK_LINES = 4_096;

function createLineReader(text: string) {
  let start = 0;
  let lineCount = 0;
  let blankCount = 0;
  let done = false;

  return () => {
    if (done) return undefined;
    if (++lineCount > MAX_XYZ_LINES)
      throw new Error(
        `XYZ exceeds the ${MAX_XYZ_LINES.toLocaleString()}-line safety limit`,
      );
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const lineEnd = end > start && text[end - 1] === "\r" ? end - 1 : end;
    if (lineEnd - start > MAX_XYZ_LINE_LENGTH)
      throw new Error(
        `XYZ line exceeds the ${MAX_XYZ_LINE_LENGTH.toLocaleString()}-character safety limit`,
      );
    const line = text.slice(start, lineEnd);
    if (line.trim() === "" && ++blankCount > MAX_XYZ_BLANK_LINES)
      throw new Error(
        `XYZ exceeds the ${MAX_XYZ_BLANK_LINES.toLocaleString()}-blank-line safety limit`,
      );
    if (newline === -1) done = true;
    else start = newline + 1;
    return { line, number: lineCount };
  };
}

function xyzFields(line: string): string[] {
  const fields: string[] = [];
  let index = 0;
  while (index < line.length) {
    while (index < line.length && isInlineWhitespace(line.charCodeAt(index)))
      index++;
    if (index === line.length) break;
    const start = index;
    while (index < line.length && !isInlineWhitespace(line.charCodeAt(index)))
      index++;
    fields.push(line.slice(start, index));
    if (fields.length === 5) break;
  }
  return fields;
}

const isInlineWhitespace = (code: number) =>
  code === 9 || code === 13 || code === 32;

export function readXyz(text: string, filename?: string): CrystalStructure {
  const nextLine = createLineReader(text);
  const countLine = nextLine();
  const count = Number(countLine?.line.trim());
  if (!Number.isInteger(count) || count < 0)
    throw new Error("XYZ first line must be a nonnegative atom count");
  if (count > MAX_XYZ_ATOMS)
    throw new Error(
      `XYZ exceeds the ${MAX_XYZ_ATOMS.toLocaleString()} source-atom safety limit`,
    );
  const commentLine = nextLine();
  if (!commentLine)
    throw new Error(`XYZ declares ${count} atoms but contains fewer rows`);

  let extra = false;
  const atoms = [];
  for (let i = 0; i < count; i++) {
    const row = nextLine();
    if (!row)
      throw new Error(`XYZ declares ${count} atoms but contains fewer rows`);
    const fields = xyzFields(row.line);
    if (fields.length < 4)
      throw new Error(`Invalid XYZ atom row ${row.number}`);
    if (fields.length > 4) extra = true;
    const cartesian = [
      Number(fields[1]),
      Number(fields[2]),
      Number(fields[3]),
    ] as const;
    if (!cartesian.every(Number.isFinite))
      throw new Error(`Invalid XYZ coordinates on row ${row.number}`);
    atoms.push({
      id: i,
      sourceIndex: i,
      label: `${fields[0]}${i + 1}`,
      element: normalizeElement(fields[0]),
      cartesian,
      occupancy: 1,
    });
  }
  for (let row = nextLine(); row; row = nextLine())
    if (row.line.trim() !== "")
      throw new Error(
        `XYZ declares ${count} atoms but contains extra atom rows`,
      );

  return {
    id: `xyz-${crypto.randomUUID()}`,
    metadata: {
      title: commentLine.line.trim() || filename || "XYZ structure",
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
  comment = "Visible atoms exported by Neptune",
): string {
  return `${atoms.length}\n${comment}\n${atoms.map((a) => `${a.element} ${a.cartesian.map((v) => v.toFixed(6)).join(" ")}`).join("\n")}\n`;
}
