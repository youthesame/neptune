export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export function validateFileSize(size: number) {
  if (size > MAX_FILE_BYTES)
    throw new Error("Files larger than 20 MiB are not supported");
}
