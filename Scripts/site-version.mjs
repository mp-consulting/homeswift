// Keeps the figures shown to people in step with the source:
// - the released version, PluginHost.version: the bridge page's "vX.Y.Z" and its Package.swift snippet (in English,
//   French, Spanish and Portuguese), and the README's Package.swift snippet;
// - the number of plugins, the folders in Plugins/: the home page's figure, the bridge page's plugins heading and the
//   README's introduction;
// - the number of MCP tools, every MCPTool(name:) in HomeswiftMCP and HomeswiftMatter by its scope: the home page's
//   figure and its consent card's counts (home.js), Read's tools, then Control's with Read's, then all of them.
//
//   node Scripts/site-version.mjs           # write the version into them
//   node Scripts/site-version.mjs --check   # exit 1 when one shows another version (CI's website job)
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const host = readFileSync(join(root, "Sources/HomeswiftPlugin/PluginHost.swift"), "utf8");
const version = host.match(/public static let version = "(\d+\.\d+\.\d+)"/)?.[1];
if (!version) throw new Error("PluginHost.swift has no version");

const isDirectory = (path) => statSync(path).isDirectory();
const plugins = readdirSync(join(root, "Plugins")).filter((name) => isDirectory(join(root, "Plugins", name))).length;

// The tools: each MCPTool( declaration's name and the first scope after it, before the next declaration.
const swiftFiles = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return isDirectory(path) ? swiftFiles(path) : name.endsWith(".swift") ? [path] : [];
});
const scopes = { read: 0, control: 0, admin: 0 };
for (const dir of ["Sources/HomeswiftMCP", "Sources/HomeswiftMatter"]) {
  for (const file of swiftFiles(join(root, dir))) {
    for (const part of readFileSync(file, "utf8").split(/\bMCPTool\(/).slice(1)) {
      if (!/^\s*name:\s*"/.test(part)) continue;
      const scope = part.match(/\bscope:\s*\.(\w+)/)?.[1];
      if (!(scope in scopes)) throw new Error(`${file}: a tool without a known scope (${scope})`);
      scopes[scope]++;
    }
  }
}
const tools = { read: scopes.read, control: scopes.read + scopes.control, admin: scopes.read + scopes.control + scopes.admin };

// Each file, and the places a figure sits in it: the pattern's first group is kept, the figure follows it.
const bridge = [
  [/(<p class="meta"><span>v)\d+\.\d+\.\d+/g, version],
  [/(from: <span class="s">")\d+\.\d+\.\d+/g, version],
  [/(<h2>)\d+(?= plugins)/g, plugins],
];
const home = [
  [/(<span class="big">)\d+(?=<\/span><small data-i18n>(?:tools|outils|herramientas|ferramentas)\b)/g, tools.admin],
  [/(<span class="big">)\d+(?=<\/span><small data-i18n>plugins\b)/g, plugins],
];
const files = {
  "site/bridge.html": bridge,
  "site/fr/bridge.html": bridge,
  "site/es/bridge.html": bridge,
  "site/pt/bridge.html": bridge,
  "site/index.html": home,
  "site/fr/index.html": home,
  "site/es/index.html": home,
  "site/pt/index.html": home,
  "site/home.js": [
    [/(const scopeCount = \{ read: )\d+/g, tools.read],
    [/(const scopeCount = \{ read: \d+, control: )\d+/g, tools.control],
    [/(const scopeCount = \{ read: \d+, control: \d+, admin: )\d+/g, tools.admin],
  ],
  "README.md": [
    [/(\.package\(url: "https:\/\/github\.com\/mp-consulting\/homeswift\.git", from: ")\d+\.\d+\.\d+/g, version],
    [/(It comes with )\d+(?= plugins)/g, plugins],
  ],
};
const figures = `${version}, ${plugins} plugins, ${tools.admin} tools (${tools.read}/${tools.control}/${tools.admin})`;

let stale = false;
for (const [file, patterns] of Object.entries(files)) {
  const path = join(root, file);
  const before = readFileSync(path, "utf8");
  let after = before;
  for (const [pattern, value] of patterns) {
    if (before.search(pattern) === -1) throw new Error(`${file} no longer has ${pattern}: update Scripts/site-version.mjs`);
    after = after.replace(pattern, `$1${value}`);
  }
  if (after === before) continue;
  if (check) { console.error(`${file} shows other figures than ${figures}: run node Scripts/site-version.mjs`); stale = true; }
  else { writeFileSync(path, after); console.log(`${file}: ${figures}`); }
}
if (stale) process.exit(1);
