export type Vec3 = readonly [number, number, number];
export type Int3 = readonly [number, number, number];
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export type FileFormat = "cif" | "pdb" | "xyz";
export type Scope = "asymmetric-unit" | "unit-cell" | "packing";

export interface Diagnostic {
  readonly severity: "warning" | "error";
  readonly category: "source" | "parser" | "display" | "blocking";
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export interface UnitCell {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly alphaDeg: number;
  readonly betaDeg: number;
  readonly gammaDeg: number;
  readonly fractionalToCartesian: Mat3;
  readonly cartesianToFractional: Mat3;
  readonly metric: Mat3;
  readonly volume: number;
}

export interface Rational {
  readonly numerator: number;
  readonly denominator: number;
}
export type RationalVec3 = readonly [Rational, Rational, Rational];
export interface SymmetryOperation {
  readonly id: number;
  readonly rotation: Mat3;
  readonly translation: RationalVec3;
  readonly sourceExpression: string;
}

export interface SourceAtom {
  readonly id: number;
  readonly sourceIndex: number;
  readonly label: string;
  readonly element: string;
  readonly fractional?: Vec3;
  readonly cartesian: Vec3;
  readonly occupancy: number;
  readonly formalCharge?: number;
  readonly disorderAssembly?: string;
  readonly disorderGroup?: string;
  readonly altLoc?: string;
  readonly residue?: {
    readonly name: string;
    readonly sequence: number;
    readonly chain: string;
  };
  readonly bIso?: number;
}

export interface BondSiteSymmetry {
  readonly operationId: number;
  readonly cellOffset: Int3;
}
export interface SourceBond {
  readonly id: number;
  readonly atomA: number;
  readonly atomB: number;
  readonly order?: number;
  readonly source: "cif" | "pdb";
  readonly symmetryA?: BondSiteSymmetry;
  readonly symmetryB?: BondSiteSymmetry;
}

export interface CrystalStructure {
  readonly id: string;
  readonly metadata: {
    readonly title: string;
    readonly filename?: string;
    readonly formula?: string;
    readonly modelIndex?: number;
    readonly modelCount?: number;
  };
  readonly sourceFormat: FileFormat;
  readonly sourceBlock?: string;
  readonly cell?: UnitCell;
  readonly spaceGroup?: {
    readonly name?: string;
    readonly internationalNumber?: number;
    readonly operationsSource: "explicit" | "identity-fallback";
  };
  readonly symmetryOperations: readonly SymmetryOperation[];
  readonly atoms: readonly SourceAtom[];
  readonly explicitBonds: readonly SourceBond[];
  readonly warnings: readonly Diagnostic[];
}

export interface AtomInstanceKey {
  readonly sourceAtomId: number;
  readonly symmetryOperationId: number;
  readonly cellOffset: Int3;
}
export interface DisplayAtom {
  readonly instanceId: number;
  readonly key: AtomInstanceKey;
  readonly sourceAtomId: number;
  readonly componentId: number;
  readonly element: string;
  readonly label: string;
  readonly fractional?: Vec3;
  readonly cartesian: Vec3;
  readonly occupancy: number;
}
export interface DisplayBond {
  readonly id: number;
  readonly atomAInstanceId: number;
  readonly atomBInstanceId: number;
  readonly source: "explicit" | "inferred";
  readonly order?: number;
  readonly cellOffsetA?: Int3;
  readonly cellOffsetB?: Int3;
}
export interface AxisRange {
  readonly min: number;
  readonly max: number;
}
export interface PackingSettings {
  readonly scope: Scope;
  readonly a: AxisRange;
  readonly b: AxisRange;
  readonly c: AxisRange;
}
export interface DisplayStructure {
  readonly sourceStructureId: string;
  readonly cell?: UnitCell;
  readonly atoms: readonly DisplayAtom[];
  readonly bonds: readonly DisplayBond[];
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly packing: PackingSettings;
  readonly warnings: readonly Diagnostic[];
}

export interface ContactResult {
  readonly id: string;
  readonly atomAInstanceId: number;
  readonly atomBInstanceId: number;
  readonly labelA: string;
  readonly labelB: string;
  readonly elementA: string;
  readonly elementB: string;
  readonly distance: number;
  readonly latticeShift: Int3;
  readonly bonded: boolean;
  readonly intermolecular: boolean;
  readonly gap?: number;
  readonly angle?: number;
}

export const identitySymmetry = (): SymmetryOperation => ({
  id: 0,
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  translation: [
    { numerator: 0, denominator: 1 },
    { numerator: 0, denominator: 1 },
    { numerator: 0, denominator: 1 },
  ],
  sourceExpression: "x,y,z",
});

export const instanceKeyString = (key: AtomInstanceKey): string =>
  `${key.sourceAtomId}:${key.symmetryOperationId}:${key.cellOffset.join(",")}`;
