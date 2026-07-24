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
  readonly sourceOrdinal: number;
  readonly sourceOrdinalAliases: readonly number[];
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
  readonly operationOrdinal: number;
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
  /** Integer translation added to atom B for an inferred periodic source bond. */
  readonly periodicShift?: Int3;
  readonly reportedDistance?: number;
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

export interface ExpandedSite {
  readonly id: number;
  readonly sourceAtomId: number;
  readonly representativeSymmetryOperationId: number;
  readonly symmetryOperationAliases: readonly number[];
  readonly wrappedFractional: Vec3;
  readonly occupancy: number;
  readonly disorderAssembly?: string;
  readonly disorderGroup?: string;
}
export interface PeriodicBond {
  readonly id: number;
  readonly siteA: number;
  readonly siteB: number;
  /** Integer translation added to site B relative to site A. */
  readonly shiftAToB: Int3;
  readonly source: "explicit" | "inferred";
  readonly order?: number;
  readonly reportedDistance?: number;
}
export interface ComponentSite {
  readonly siteId: number;
  readonly unwrapOffset: Int3;
}
export interface MolecularComponent {
  readonly templateId: number;
  readonly kind: "finite-molecule" | "periodic-network";
  readonly networkRank: 0 | 1 | 2 | 3;
  readonly sites: readonly ComponentSite[];
  readonly canonicalShift: Int3;
}
export interface PreparedStructure {
  readonly sourceStructureId: string;
  readonly sites: readonly ExpandedSite[];
  readonly bonds: readonly PeriodicBond[];
  readonly components: readonly MolecularComponent[];
  readonly warnings: readonly Diagnostic[];
}

export interface DisorderFilter {
  readonly showCommon: boolean;
  readonly visibleGroupsByAssembly: Readonly<Record<string, readonly string[]>>;
}
export const showAllDisorder: DisorderFilter = {
  showCommon: true,
  visibleGroupsByAssembly: {},
};
export const UNASSEMBLED_DISORDER_KEY = "(unassembled)";
export const disorderAssemblyKey = (
  assembly: string | undefined,
  group: string | undefined,
): string | undefined =>
  group ? (assembly ?? UNASSEMBLED_DISORDER_KEY) : undefined;

export interface AtomInstanceKey {
  readonly sourceAtomId: number;
  readonly symmetryOperationId: number;
  readonly cellOffset: Int3;
}
export type ComponentKind =
  "finite-molecule" | "periodic-network" | "non-periodic";
export interface DisplayAtom {
  readonly instanceId: number;
  readonly stableId: string;
  readonly periodicSiteId?: number;
  readonly key: AtomInstanceKey;
  readonly sourceAtomId: number;
  /** Compatibility alias for componentTemplateId. */
  readonly componentId: number;
  readonly representativeSymmetryOperationId: number;
  readonly symmetryOperationAliases: readonly number[];
  readonly wrappedFractional?: Vec3;
  readonly unwrapOffset: Int3;
  readonly componentTemplateId: number;
  readonly componentReplica: Int3;
  readonly componentInstanceId: string;
  readonly componentKind: ComponentKind;
  readonly componentNetworkRank?: 0 | 1 | 2 | 3;
  readonly element: string;
  readonly label: string;
  readonly fractional?: Vec3;
  readonly cartesian: Vec3;
  readonly occupancy: number;
  readonly formalCharge?: number;
  readonly disorderAssembly?: string;
  readonly disorderGroup?: string;
}
export interface DisplayBond {
  readonly id: number;
  readonly atomAInstanceId: number;
  readonly atomBInstanceId: number;
  readonly source: "explicit" | "inferred";
  readonly order?: number;
  /** Only periodic-network bonds may use endpoint offsets. */
  readonly cellOffsetA?: Int3;
  readonly cellOffsetB?: Int3;
  readonly periodicShift?: Int3;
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

export type BondedFilter = "all" | "exclude" | "only";
export type MolecularRelation = "all" | "intermolecular" | "intramolecular";
export interface ContactResult {
  readonly id: string;
  readonly atomAInstanceId: number;
  readonly atomBInstanceId: number;
  readonly atomAStableId?: string;
  readonly atomBStableId?: string;
  readonly labelA: string;
  readonly labelB: string;
  readonly elementA: string;
  readonly elementB: string;
  readonly distance: number;
  readonly latticeShift: Int3;
  readonly bonded: boolean;
  readonly intermolecular: boolean;
  readonly radiusSum?: number;
  readonly gap?: number;
  readonly angle?: number;
  readonly donorAcceptorDistance?: number;
}

export type AtomDisplayStyle =
  "ball-and-stick" | "stick" | "space-filling" | "wireframe" | "atom-only";
export type AtomStyleOverrides = Readonly<Record<string, AtomDisplayStyle>>;
export type AtomColorOverrides = Readonly<Record<string, string>>;
export type ComponentColorOverrides = Readonly<Record<string, string>>;
export interface ColorOverrideState {
  readonly atomColorOverrides: AtomColorOverrides;
  readonly componentColorOverrides: ComponentColorOverrides;
}

export interface PreparedComparisonStructure {
  readonly structure: CrystalStructure;
  readonly prepared: PreparedStructure;
  readonly disorderFilter?: DisorderFilter;
}
export interface PackingSimilarityResult {
  readonly score?: number;
  readonly crystalDistance?: number;
  readonly meanDistanceContribution?: number;
  readonly meanOrientationShapeContribution?: number;
  readonly environmentsReference: number;
  readonly environmentsCandidate: number;
  readonly reason?: string;
  readonly label: "Neptune local packing fingerprint score";
  readonly heuristic: true;
  readonly nonProprietary: true;
}

export const identitySymmetry = (): SymmetryOperation => ({
  id: 0,
  sourceOrdinal: 1,
  sourceOrdinalAliases: [1],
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
