import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);

export async function buildPage({ entries, css, outdir, format = "esm" }) {
  const tailwind = join(dirname(require.resolve("@tailwindcss/cli/package.json")), "dist/index.mjs");
  await Promise.all([
    build({ entryPoints: entries, outdir, bundle: true, minify: true, format, target: "chrome120", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning" }),
    ...Object.entries(css).map(([input, output]) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [tailwind, "-i", input, "-o", join(outdir, output), "--minify"], { stdio: ["ignore", "ignore", "pipe"] });
      let errors = "";
      child.stderr.on("data", (data) => { errors += data; });
      child.on("close", (code) => (code ? reject(new Error(errors)) : resolve()));
    })),
  ]);
}
