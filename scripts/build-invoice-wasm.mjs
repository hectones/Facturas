import { copyFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const crateDirectory = path.join(projectRoot, "rust", "invoice-calculator");
const result = spawnSync(
  "cargo",
  ["build", "--release", "--target", "wasm32-unknown-unknown"],
  { cwd: crateDirectory, stdio: "inherit" },
);

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
} else {
  const wasmFile = path.join(
    crateDirectory,
    "target",
    "wasm32-unknown-unknown",
    "release",
    "invoice_calculator.wasm",
  );
  const publicDirectory = path.join(projectRoot, "public");
  await mkdir(publicDirectory, { recursive: true });
  await copyFile(wasmFile, path.join(publicDirectory, "invoice-calculator.wasm"));
}
