// Copy the pinned bridge and its production dependencies into the app's runtime files.
const { cpSync, mkdirSync, rmSync } = require("node:fs");
const { createRequire } = require("node:module");
const { basename, dirname, join, relative, resolve, sep } = require("node:path");
const { packages } = require("../package-lock.json");

const root = resolve(__dirname, "..");
const output = join(root, "out", "mcp-remote-runtime");
const included = new Set();

function include(name, from) {
  const search = createRequire(join(root, from, "package.json")).resolve.paths(name);
  const location = search.map(dir => relative(root, join(dir, name)).split(sep).join("/"))
    .find(candidate => packages[candidate]);
  if (!location) throw new Error(`The connector runtime is missing ${name} in the lockfile`);
  if (included.has(location)) return;
  included.add(location);
  for (const dependency of Object.keys(packages[location].dependencies ?? {})) {
    include(dependency, location);
  }
}

include("mcp-remote", "");
rmSync(output, { recursive: true, force: true });
for (const location of included) {
  const source = join(root, location);
  const target = join(output, location);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    verbatimSymlinks: true,
    filter: file => basename(file) !== "node_modules",
  });
}
