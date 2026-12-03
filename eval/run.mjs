// Step 2: the model under test pre-reads every document with one version of the prompt.
//
//   node eval/run.mjs --prompt v0 --split train          (eval/prompts/v0.txt, the first live prompt)
//   node eval/run.mjs --prompt live --split train        (the prompt now in lib/analyze.js)
//   node eval/run.mjs --prompt v0 --model claude-opus-5-5 --name opus-v0   (another model, stored under its own name)
//   node eval/run.mjs --prompt v0 --demo                 (keyword rules, no API: tests the pipeline)
import fs from "node:fs";
import path from "node:path";
import { analyze, demoAnalyze, SYSTEM } from "../lib/analyze.js";
import { paragraphsFromText, segment } from "../lib/extract.js";
import { count, dataDir, documents, exists, flags, here, pool, READER, usage, writeJson } from "./common.mjs";

const opt = flags({ prompt: "v0", split: "train", model: READER });
const system = opt.prompt === "live" ? SYSTEM : fs.readFileSync(path.join(here, "prompts", `${opt.prompt}.txt`), "utf8");
const name = opt.name || opt.prompt;
const out = (d) => path.join(dataDir, "runs", name, `${d.id}.json`);
const docs = documents(opt.split).filter((d) => !exists(out(d)));

console.log(`Pre-reading ${docs.length} ${opt.split} documents with ${opt.demo ? "demo rules" : opt.model}, prompt ${opt.prompt}, stored as ${name}…`);
const failed = await pool(docs, 8, async (doc) => {
  const paragraphs = segment(paragraphsFromText(doc.text));
  const purpose = doc.reader ? `I am ${doc.reader}.` : "";
  const started = Date.now();
  const result = opt.demo ? demoAnalyze(paragraphs, false) : await analyze(paragraphs, purpose, false, { model: opt.model, system, onMessage: count });
  writeJson(out(doc), { id: doc.id, seconds: (Date.now() - started) / 1000, ...result });
});
console.log(`Done. ${failed} failed. Tokens: ${usage.input} in, ${usage.output} out.`);
