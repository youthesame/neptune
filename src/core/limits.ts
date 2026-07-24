export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_SOURCE_BONDS = 200_000;
// Display bonds are cloned from the worker and expanded into Three.js geometry, so
// keep the cap conservative even when the displayed atom count remains modest.
export const MAX_DISPLAY_BONDS = 500_000;
// Each explicit-bond orbit trial performs symmetry transforms and metric endpoint
// lookups in the worker, so bound CPU work independently of the deduplicated result.
export const MAX_EXPLICIT_BOND_ORBIT_CHECKS = 2_000_000;

export function validateFileSize(size: number) {
  if (size > MAX_FILE_BYTES)
    throw new Error("Files larger than 20 MiB are not supported");
}
