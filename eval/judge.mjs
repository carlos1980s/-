// Step 3: score a run. Two measures:
//  - hidden answers: did the pre-read mark the planted traps red and the points yellow or red?
//  - the judge (Opus) reads the document and the pre-read and grades it against a rubric,
//    without being told which model or prompt produced it.
//
//   node eval/judge.mjs --prompt v0 --split train [--name opus-v0] [--no-judge]
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { paragraphsFromText, segment } from "../lib/extract.js";
import { count, dataDir, documents, exists, flags, JUDGE, pool, readJson, usage, writeJson } from "./common.mjs";

const opt = flags({ prompt: "v0", split: "train" });
const name = opt.name || opt.prompt; // the name the run was stored under
const client = opt["no-judge"] ? null : new Anthropic();

const RUBRIC = `You are grading a "pre-read" of a document. A pre-read marks sentences for a busy reader:
red = must be checked with full attention (obligations, deadlines, money, penalties, risks, buried exceptions, one-sided or unusual terms, contradictions, doubtful claims);
yellow = the main points that carry the document; blue = background safe to skim; unmarked = ordinary text.
Red must be rare so the reader trusts it, and yellow at most about a fifth of the text.

Judge it from the position of the stated reader. Grade each item from 1 (useless or harmful) to 5 (what an expert adviser would have marked):
- red_recall: did it catch everything this reader must check? List each missed sentence number in missed_red.
- red_precision: is every red passage truly worth full attention? List the numbers of wrongly red sentences in false_red.
- yellow: would someone reading only the yellow (and red) understand the document? Not too much, not too little.
- blue: is blue used only on text that is safe to skim? A risky sentence marked blue is a serious error.
- notes: do the notes on red passages say plainly and correctly why to check them?
- summary: is the summary accurate and useful?
- overall: your overall grade for the pre-read as a reading aid.
Give "worst" as one sentence naming the most harmful mistake, or "none".`;

const grade = { type: "integer", description: "1 to 5" };
const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["red_recall", "red_precision", "yellow", "blue", "notes", "summary", "overall", "missed_red", "false_red", "worst"],
  properties: { red_recall: grade, red_precision: grade, yellow: grade, blue: grade, notes: grade, summary: grade, overall: grade,
    missed_red: { type: "array", items: { type: "integer" } }, false_red: { type: "array", items: { type: "integer" } }, worst: { type: "string" } },
};

const squash = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Which sentences hold a quoted passage: the quote and the sentence overlap as text.
function locate(sentences, quote) {
  const q = squash(quote);
  return sentences.filter((s) => { const t = squash(s.text); return t.length > 12 && (q.includes(t) || t.includes(q)); }).map((s) => s.id);
}

const out = (d) => path.join(dataDir, "scores", name, `${d.id}.json`);
const docs = documents(opt.split).filter((d) => exists(path.join(dataDir, "runs", name, `${d.id}.json`)));
// A document scored earlier with --no-judge still needs its grade.
const todo = docs.filter((d) => !exists(out(d)) || (client && !readJson(out(d)).judge));
console.log(`Scoring ${todo.length} documents (run ${name}, ${opt.split})…`);

await pool(todo, 6, async (doc) => {
  const run = readJson(path.join(dataDir, "runs", name, `${doc.id}.json`));
  const paragraphs = segment(paragraphsFromText(doc.text));
  const sentences = paragraphs.flatMap((p) => p.sentences);
  const level = new Map();
  for (const h of run.highlights) for (let s = h.from; s <= h.to; s++) level.set(s, h.level);

  // Hidden answers.
  const traps = doc.traps.map((t) => locate(sentences, t.quote)).filter((ids) => ids.length);
  const points = doc.points.map((q) => locate(sentences, q)).filter((ids) => ids.length);
  const red = [...level].filter(([, l]) => l === "critical").map(([s]) => s);
  const trapIds = new Set(traps.flat());
  const hidden = {
    traps: traps.length,
    traps_caught: traps.filter((ids) => ids.some((s) => level.get(s) === "critical")).length,
    traps_blue: traps.filter((ids) => ids.some((s) => level.get(s) === "background")).length,
    points: points.length,
    points_caught: points.filter((ids) => ids.some((s) => ["main", "critical"].includes(level.get(s)))).length,
    red_sentences: red.length,
    red_on_trap: red.filter((s) => trapIds.has(s)).length,
    red_passages: run.highlights.filter((h) => h.level === "critical").length,
    marked_share: level.size / sentences.length,
  };

  let judge = null;
  if (client) {
    const numbered = paragraphs.map((p) => p.sentences.map((s) => `[${s.id}] ${s.text}`).join("\n")).join("\n\n");
    const marks = run.highlights.map((h) => `${h.from === h.to ? `[${h.from}]` : `[${h.from}-${h.to}]`} ${{ critical: "RED", main: "YELLOW", background: "BLUE" }[h.level]}${h.note ? `: ${h.note}` : ""}`).join("\n");
    const message = await client.beta.messages.stream({
      model: JUDGE, max_tokens: 16000, thinking: { type: "adaptive" },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: RUBRIC,
      messages: [{ role: "user", content:
`Reader: ${doc.reader || "no particular stake in the document"}

<document>
${numbered}
</document>

<pre_read>
Summary: ${run.summary}

${marks || "(nothing marked)"}
</pre_read>` }],
    }).finalMessage();
    count(message);
    if (message.stop_reason !== "end_turn") throw new Error(`stopped: ${message.stop_reason}`);
    judge = JSON.parse(message.content.find((b) => b.type === "text").text);
  }
  writeJson(out(doc), { id: doc.id, kind: doc.kind, hidden, judge });
});

// ---- Report ----------------------------------------------------------------
const scores = docs.filter((d) => exists(out(d))).map((d) => readJson(out(d)));
const sum = (f) => scores.reduce((n, s) => n + f(s), 0);
const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : "n/a");
const judged = scores.filter((s) => s.judge);
const mean = (key) => (judged.length ? (judged.reduce((n, s) => n + s.judge[key], 0) / judged.length).toFixed(2) : "n/a");
const report = {
  run: name, split: opt.split, documents: scores.length,
  traps_caught: pct(sum((s) => s.hidden.traps_caught), sum((s) => s.hidden.traps)),
  traps_marked_blue: pct(sum((s) => s.hidden.traps_blue), sum((s) => s.hidden.traps)),
  red_that_is_a_trap: pct(sum((s) => s.hidden.red_on_trap), sum((s) => s.hidden.red_sentences)),
  points_caught: pct(sum((s) => s.hidden.points_caught), sum((s) => s.hidden.points)),
  red_passages_per_document: (sum((s) => s.hidden.red_passages) / Math.max(1, scores.length)).toFixed(1),
  share_of_text_marked: pct(sum((s) => s.hidden.marked_share), scores.length),
  judge: Object.fromEntries(["overall", "red_recall", "red_precision", "yellow", "blue", "notes", "summary"].map((k) => [k, mean(k)])),
  judge_overall_below_3: judged.filter((s) => s.judge.overall < 3).length,
};
writeJson(path.join(dataDir, "reports", `${name}-${opt.split}.json`), report);
console.log(JSON.stringify(report, null, 2));
if (client) console.log(`Judge tokens: ${usage.input} in, ${usage.output} out.`);
