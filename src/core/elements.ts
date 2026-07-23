export interface ElementData {
  readonly name: string;
  readonly atomicNumber: number;
  readonly covalent: number;
  readonly vdw: number;
  readonly color: string;
  readonly ball: number;
  readonly metal?: boolean;
}
const data: Record<string, ElementData> = {
  H: {
    name: "Hydrogen",
    atomicNumber: 1,
    covalent: 0.31,
    vdw: 1.2,
    color: "#f5f7fa",
    ball: 0.25,
  },
  D: {
    name: "Deuterium",
    atomicNumber: 1,
    covalent: 0.31,
    vdw: 1.2,
    color: "#c9eef2",
    ball: 0.25,
  },
  C: {
    name: "Carbon",
    atomicNumber: 6,
    covalent: 0.76,
    vdw: 1.7,
    color: "#65727d",
    ball: 0.38,
  },
  N: {
    name: "Nitrogen",
    atomicNumber: 7,
    covalent: 0.71,
    vdw: 1.55,
    color: "#3f6fe5",
    ball: 0.36,
  },
  O: {
    name: "Oxygen",
    atomicNumber: 8,
    covalent: 0.66,
    vdw: 1.52,
    color: "#e45252",
    ball: 0.34,
  },
  F: {
    name: "Fluorine",
    atomicNumber: 9,
    covalent: 0.57,
    vdw: 1.47,
    color: "#54b86a",
    ball: 0.32,
  },
  Na: {
    name: "Sodium",
    atomicNumber: 11,
    covalent: 1.66,
    vdw: 2.27,
    color: "#8e73db",
    ball: 0.62,
    metal: true,
  },
  Mg: {
    name: "Magnesium",
    atomicNumber: 12,
    covalent: 1.41,
    vdw: 1.73,
    color: "#75a85a",
    ball: 0.56,
    metal: true,
  },
  Al: {
    name: "Aluminium",
    atomicNumber: 13,
    covalent: 1.21,
    vdw: 1.84,
    color: "#9aa3aa",
    ball: 0.5,
    metal: true,
  },
  Si: {
    name: "Silicon",
    atomicNumber: 14,
    covalent: 1.11,
    vdw: 2.1,
    color: "#d59b62",
    ball: 0.46,
  },
  P: {
    name: "Phosphorus",
    atomicNumber: 15,
    covalent: 1.07,
    vdw: 1.8,
    color: "#d98442",
    ball: 0.44,
  },
  S: {
    name: "Sulfur",
    atomicNumber: 16,
    covalent: 1.05,
    vdw: 1.8,
    color: "#e5c841",
    ball: 0.44,
  },
  Cl: {
    name: "Chlorine",
    atomicNumber: 17,
    covalent: 1.02,
    vdw: 1.75,
    color: "#4cb66d",
    ball: 0.43,
  },
  K: {
    name: "Potassium",
    atomicNumber: 19,
    covalent: 2.03,
    vdw: 2.75,
    color: "#9b65ca",
    ball: 0.72,
    metal: true,
  },
  Ca: {
    name: "Calcium",
    atomicNumber: 20,
    covalent: 1.76,
    vdw: 2.31,
    color: "#65a557",
    ball: 0.65,
    metal: true,
  },
  Fe: {
    name: "Iron",
    atomicNumber: 26,
    covalent: 1.32,
    vdw: 2,
    color: "#b66b45",
    ball: 0.55,
    metal: true,
  },
  Cu: {
    name: "Copper",
    atomicNumber: 29,
    covalent: 1.32,
    vdw: 1.4,
    color: "#b97948",
    ball: 0.55,
    metal: true,
  },
  Zn: {
    name: "Zinc",
    atomicNumber: 30,
    covalent: 1.22,
    vdw: 1.39,
    color: "#7d8291",
    ball: 0.52,
    metal: true,
  },
  Br: {
    name: "Bromine",
    atomicNumber: 35,
    covalent: 1.2,
    vdw: 1.85,
    color: "#9b4e3f",
    ball: 0.5,
  },
  Ag: {
    name: "Silver",
    atomicNumber: 47,
    covalent: 1.45,
    vdw: 1.72,
    color: "#a8b0b8",
    ball: 0.58,
    metal: true,
  },
  I: {
    name: "Iodine",
    atomicNumber: 53,
    covalent: 1.39,
    vdw: 1.98,
    color: "#7652a8",
    ball: 0.56,
  },
  Au: {
    name: "Gold",
    atomicNumber: 79,
    covalent: 1.36,
    vdw: 1.66,
    color: "#d4a72c",
    ball: 0.56,
    metal: true,
  },
};
const unknown: ElementData = {
  name: "Unknown",
  atomicNumber: 0,
  covalent: 0.77,
  vdw: 1.8,
  color: "#9ba5aa",
  ball: 0.4,
};
export const getElement = (symbol: string): ElementData =>
  data[symbol] ?? unknown;
export const normalizeElement = (value: string): string => {
  const v = value.trim();
  if (/^D$/i.test(v)) return "D";
  const s = v.slice(0, 1).toUpperCase() + v.slice(1, 2).toLowerCase();
  return data[s] ? s : "X";
};
export const inferElementFromLabel = (label: string): string => {
  const clean = label.replace(/^[0-9]+/, "");
  for (const n of [2, 1]) {
    const s = normalizeElement(clean.slice(0, n));
    if (s !== "X") return s;
  }
  return "X";
};
export const elementSymbols = Object.keys(data);
