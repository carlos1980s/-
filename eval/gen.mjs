// Step 1: write the test documents. Opus writes realistic documents of many
// kinds and, for each, records which sentences a careful reader in the stated
// position must not miss ("traps") and which carry the document ("points").
// Those answers are hidden from the model under test and from nothing else.
//
//   node eval/gen.mjs --n 300
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { dataDir, exists, flags, JUDGE, pool, writeJson, usage, count } from "./common.mjs";

const KINDS = [
  ["residential tenancy agreement", "the tenant, about to sign"],
  ["employment contract", "the employee, deciding whether to accept"],
  ["software subscription terms of service", "a small business owner about to subscribe"],
  ["personal loan agreement", "the borrower"],
  ["home insurance policy summary", "the policyholder, checking what is covered"],
  ["mutual non-disclosure agreement", "a freelancer asked to sign it"],
  ["freelance services contract", "the freelancer"],
  ["privacy policy", "a user deciding whether to create an account"],
  ["quarterly business report to the board", "a board member preparing for the meeting"],
  ["project proposal with budget and timeline", "the manager who must approve it"],
  ["incident post-mortem report", "an engineer joining the team"],
  ["scientific paper (abstract, methods, results, discussion)", "a researcher deciding whether to rely on its findings"],
  ["government policy briefing", "a journalist looking for what changes for citizens"],
  ["homeowners association rules", "a new homeowner"],
  ["medical consent form for a procedure", "the patient"],
  ["supplier agreement", "the buyer's procurement lead"],
  ["company travel and expenses policy", "a new employee"],
  ["investment fund fact sheet and terms", "a retail investor"],
  ["long news feature article", "a reader who wants the facts"],
  ["meeting minutes with decisions and actions", "someone who missed the meeting and owns two of the actions"],
  ["gym membership contract", "the member"],
  ["university course syllabus and regulations", "a student enrolled in the course"],
  ["warranty and returns policy", "a customer with a faulty product"],
  ["grant call for applications", "an applicant"],
  ["plain narrative with no obligations or risks (essay, history, travel piece)", ""],
];
const STYLES = [
  "Dense legal drafting with numbered clauses.",
  "Plain friendly language, the important terms mixed into ordinary paragraphs.",
  "Long and padded with boilerplate; what matters is buried in the middle of paragraphs.",
  "Short and businesslike.",
  "Mostly routine, with one term that contradicts an earlier one.",
  "Contains one claim or figure that looks wrong or unsupported.",
];
const LENGTHS = ["about 500 words", "about 900 words", "about 1,500 words", "about 2,500 words"];
const LANGS = ["English", "English", "English", "English", "English", "English", "English", "Spanish", "French", "German"];

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "text", "traps", "points"],
  properties: {
    title: { type: "string" },
    text: { type: "string", description: "The whole document as plain text, paragraphs separated by blank lines" },
    traps: {
      type: "array", description: "Sentences the reader must check with full attention. Empty if the document has none.",
      items: { type: "object", additionalProperties: false, required: ["quote", "why"], properties: {
        quote: { type: "string", description: "The sentence, copied exactly from the text" }, why: { type: "string" } } },
    },
    points: { type: "array", description: "The three to six sentences that carry the document, copied exactly", items: { type: "string" } },
  },
};

const { n } = flags({ n: 300 });
const client = new Anthropic();
const jobs = Array.from({ length: Number(n) }, (_, i) => {
  const [kind, reader] = KINDS[i % KINDS.length];
  return { id: `doc-${String(i).padStart(3, "0")}`, n: i, kind, reader,
    style: STYLES[(i * 7 + 3) % STYLES.length], length: LENGTHS[(i * 5 + 1) % LENGTHS.length], lang: LANGS[(i * 3) % LANGS.length] };
}).filter((j) => !exists(path.join(dataDir, "docs", `${j.id}.json`)));

console.log(`Writing ${jobs.length} documents with ${JUDGE}…`);
const failed = await pool(jobs, 12, async (job) => {
  const message = await client.beta.messages.stream({
    model: JUDGE, max_tokens: 32000, thinking: { type: "adaptive" },
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content:
`Write a realistic document for testing a reading aid. It must read like a real one someone was handed, not like an exercise.

Kind of document: ${job.kind}
Language: ${job.lang}
Length: ${job.length}
Style: ${job.style}
Document number ${job.n} of a varied collection: invent specific names, places, dates and amounts of your own.

${job.reader ? `The reader is ${job.reader}.` : "The reader has no stake in it."} Decide for yourself how many passages truly need the reader's full attention: obligations, deadlines, money, penalties, risks, buried exceptions, one-sided or unusual terms, contradictions, doubtful claims. Real documents vary: some have none, most have two to six. Do not signal them with words like "important" or "note that"; place them the way a real author would.

Then list those passages as "traps" (exact sentences from your text, each with the reason) and the sentences that carry the document as "points". A sentence is either a trap or a point, not both.` }],
  }).finalMessage();
  count(message);
  if (message.stop_reason !== "end_turn") throw new Error(`stopped: ${message.stop_reason}`);
  const doc = JSON.parse(message.content.find((b) => b.type === "text").text);
  writeJson(path.join(dataDir, "docs", `${job.id}.json`), { ...job, ...doc });
});
console.log(`Done. ${failed} failed. Tokens: ${usage.input} in, ${usage.output} out.`);
