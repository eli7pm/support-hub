import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const listPath = new URL("../.private-names", import.meta.url);
if (!existsSync(listPath)) {
  console.log("No .private-names file, so private names weren't checked.");
  process.exit(0);
}
const names = readFileSync(listPath, "utf8").split("\n").map((n) => n.trim().toLowerCase()).filter(Boolean);
const skip = ["node_modules", ".git", ".idea", "test-results", "playwright-report"].flatMap((name) => ["-name", name, "-o"]).slice(0, -1);
const files = execFileSync("find", [".", "(", ...skip, ")", "-prune", "-o", "-type", "f", "-not", "-name", ".private-names", "-not", "-name", "pnpm-lock.yaml", "-print"], { encoding: "utf8", cwd: new URL("..", import.meta.url), maxBuffer: 1e8 }).trim().split("\n");
const found = files.flatMap((file) => {
  const text = `${file}\n${readFileSync(new URL(`../${file}`, import.meta.url), "utf8")}`.toLowerCase();
  return names.filter((name) => text.includes(name)).map((name) => `${file}: ${name}`);
});
if (found.length) {
  console.error(`Private names found:\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`${files.length} files checked, no private names.`);
