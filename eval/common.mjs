// Shared helpers for the evaluation scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = path.join(here, "data");
export const JUDGE = "claude-opus-5-5";
export const READER = "claude-haiku-5-5";

export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
export const exists = (file) => fs.existsSync(file);

// Command-line flags like --n 300 or --split test.
export function flags(defaults) {
  const out = { ...defaults };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") || argv[i + 1] === undefined ? true : argv[++i];
  }
  return out;
}

// Run `work` over `items`, a few at a time. A failed item is reported and skipped.
export async function pool(items, size, work) {
  let next = 0, done = 0, failed = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await work(item); } catch (err) { failed++; console.error(`  failed ${item.id ?? item}: ${err.message}`); }
      if (++done % 20 === 0) console.log(`  ${done}/${items.length}`);
    }
  }));
  return failed;
}

// The documents of one split. Every fifth document is held out as the test set.
export function documents(split) {
  const dir = path.join(dataDir, "docs");
  if (!exists(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .map((f) => readJson(path.join(dir, f)))
    .filter((d) => split === "all" || (d.n % 5 === 0 ? "test" : "train") === split);
}

export const usage = { input: 0, output: 0 };
export function count(message) {
  usage.input += message.usage.input_tokens + (message.usage.cache_read_input_tokens || 0) + (message.usage.cache_creation_input_tokens || 0);
  usage.output += message.usage.output_tokens;
}
