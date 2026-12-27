import * as fs from "node:fs";
import * as path from "node:path";

export const ENV_FILE_PREVIEW = "Open this file in Files to manage its keys.";

const sampleSuffix = /\.(?:example|sample|template|dist)$/i;

function envBasename(file: string): string {
  const name = file.split(/[\\/]/).at(-1)?.split(":", 1)[0].replace(/[. ]+$/, "") ?? "";
  return /^\.env(?:\.|$)/i.test(name) ? name : "";
}

export function isEnvFileName(file: string): boolean {
  const name = envBasename(file);
  return !!name && !sampleSuffix.test(name);
}

export function isEnvSampleName(file: string): boolean {
  return sampleSuffix.test(envBasename(file));
}

/** Use the native realpath on Windows to resolve both links and long names. */
export function resolveContentPath(file: string): { path: string; protected: boolean } {
  const real = fs.realpathSync.native(file);
  return { path: real, protected: isEnvFileName(file) || isEnvFileName(real) };
}

/** For previews that can legitimately refer to a deleted file (Git). */
export function isProtectedContentPath(file: string, allowMissing = false): boolean {
  if (isEnvFileName(file)) return true;
  if (process.platform === "win32" && path.parse(file).base.includes(":")) return true;
  try {
    return resolveContentPath(file).protected;
  } catch (error) {
    if (!allowMissing || (error as NodeJS.ErrnoException).code !== "ENOENT") return true;
    try { return fs.lstatSync(file).isSymbolicLink(); } catch (missing) {
      return (missing as NodeJS.ErrnoException).code !== "ENOENT";
    }
  }
}
