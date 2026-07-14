import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Parse `--name value` command-line options without adding a dependency. */
export function parseOptions(args = process.argv.slice(2)): Map<string, string> {
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith("--")) continue;
    const [name, inline] = token.slice(2).split("=", 2);
    const value = inline ?? args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for --${name}`);
    if (inline === undefined) index++;
    options.set(name, value);
  }
  return options;
}

/** Return a required CLI option or throw an actionable error. */
export function requiredOption(options: Map<string, string>, name: string): string {
  const value = options.get(name)?.trim();
  if (!value) throw new Error(`Required option missing: --${name}`);
  return value;
}

/** Read and parse a UTF-8 JSON file. */
export async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(path.resolve(file), "utf8"));
}

/** Write stable, human-readable JSON and create its parent directory. */
export async function writeJson(file: string, value: unknown): Promise<string> {
  const resolved = path.resolve(file);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return resolved;
}

/** Convert a repository-relative path to a portable file URL. */
export function fileUrl(file: string): string {
  return pathToFileURL(path.resolve(file)).href;
}
