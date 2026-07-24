import {
  UNASSEMBLED_DISORDER_KEY,
  disorderAssemblyKey,
  type CrystalStructure,
  type DisplayAtom,
} from "../core/model";

export function symmetryOperationLabel(
  structure:
    Pick<CrystalStructure, "symmetryOperations" | "spaceGroup"> | undefined,
  atom: Pick<DisplayAtom, "representativeSymmetryOperationId">,
): string {
  const operation = structure?.symmetryOperations.find(
    (candidate) => candidate.id === atom.representativeSymmetryOperationId,
  );
  if (!operation) return `Unknown (${atom.representativeSymmetryOperationId})`;
  if (structure?.spaceGroup?.operationsSource === "identity-fallback")
    return "Identity fallback";
  if (operation.sourceOrdinal === 0) return "Synthesized identity";
  const aliases = operation.sourceOrdinalAliases.filter(
    (ordinal) => ordinal !== operation.sourceOrdinal,
  );
  return aliases.length
    ? `${operation.sourceOrdinal} (aliases: ${aliases.join(", ")})`
    : String(operation.sourceOrdinal);
}

export function disorderLabel(
  atom: Pick<DisplayAtom, "disorderAssembly" | "disorderGroup">,
): string {
  if (!atom.disorderGroup) return "Common";
  const key = disorderAssemblyKey(atom.disorderAssembly, atom.disorderGroup);
  return key === UNASSEMBLED_DISORDER_KEY
    ? `Group ${atom.disorderGroup} (Unassembled)`
    : `${atom.disorderAssembly}/${atom.disorderGroup}`;
}
