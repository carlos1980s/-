import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";
import {
  paragraphsFromText, paragraphsFromPdf, paragraphsFromDocx, paragraphsFromUrl, segment,
} from "./lib/extract.js";
import { analyze, demoAnalyze, explain } from "./lib/analyze.js";

const DEMO = process.env.PREREAD_DEMO === "1";
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

app.get("/healthz", (_req, res) => res.send("ok"));

// Optional password for a public deployment, so strangers cannot spend the API key.
// Any user name works; only the password is checked.
const PASSWORD = process.env.APP_PASSWORD;
const sha = (v) => crypto.createHash("sha256").update(v).digest();
function authorized(req) {
  if (!PASSWORD) return true;
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  const given = scheme === "Basic" ? Buffer.from(encoded || "", "base64").toString().split(":").slice(1).join(":") : "";
  return crypto.timingSafeEqual(sha(given), sha(PASSWORD));
}
// People who receive a shared document or a certificate have no password. They
// can open those two pages, the files the page needs, and nothing that starts
// a new pre-read. (An explanation is checked inside its own route.)
const OPEN = /^\/(c\/[\w.-]+|r|style\.css|app\.js|img\/.*|fonts\/.*|api\/certificate(\/[\w.-]+)?|api\/explain)$/;
app.use((req, res, next) => {
  if (authorized(req) || OPEN.test(req.path)) return next();
  res.set("WWW-Authenticate", 'Basic realm="Glasspaper"').status(401).send("Password required.");
});

// Sharing without a database. A certificate is its own record: the facts,
// signed by this server, travel in the link, so the link cannot be altered.
// A shared document also travels in its link; the server only signs a token
// for it, which lets the person who receives it ask for explanations.
const SECRET = sha(`glasspaper:${process.env.SHARE_SECRET || process.env.ANTHROPIC_API_KEY || "demo"}`);
const signature = (text) => crypto.createHmac("sha256", SECRET).update(text).digest("base64url").slice(0, 32);
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const shareToken = (hash) => signature(`share:${hash}`);
const validShare = (share) => /^[0-9a-f]{64}$/.test(share?.hash || "") && same(share.token, shareToken(share.hash));
// A small allowance per key and hour, kept in memory.
const used = new Map();
function allow(key, limit) {
  const hour = Math.floor(Date.now() / 3600000);
  const u = used.get(key);
  if (!u || u.hour !== hour) { used.set(key, { hour, n: 1 }); if (used.size > 5000) used.clear(); return true; }
  return ++u.n <= limit;
}

const dir = (p) => new URL(p, import.meta.url).pathname;
// The certificate page and the page for a shared document are the same app.
app.get(["/c/:id", "/r"], (_req, res) => res.sendFile(dir("./public/index.html")));
app.use("/fonts/inter", express.static(dir("./node_modules/@fontsource-variable/inter"), { maxAge: "30d" }));
app.use("/fonts/serif", express.static(dir("./node_modules/@fontsource/instrument-serif"), { maxAge: "30d" }));
app.use("/fonts/fraunces", express.static(dir("./node_modules/@fontsource-variable/fraunces"), { maxAge: "30d" }));
app.use("/fonts/figtree", express.static(dir("./node_modules/@fontsource-variable/figtree"), { maxAge: "30d" }));
app.use(express.static(dir("./public")));

app.get("/api/config", (_req, res) => res.json({ demo: DEMO }));

app.post("/api/preread", upload.single("file"), async (req, res) => {
  try {
    const { text, url, purpose } = req.body ?? {};
    const bulletproof = req.body?.bulletproof !== "0"; // always on in the app
    let title = "Pasted text";
    let raw;

    if (req.file) {
      title = Buffer.from(req.file.originalname, "latin1").toString("utf8");
      const name = title.toLowerCase();
      if (name.endsWith(".pdf")) raw = await paragraphsFromPdf(req.file.buffer);
      else if (name.endsWith(".docx")) raw = await paragraphsFromDocx(req.file.buffer);
      else if (/\.(txt|md)$/.test(name)) raw = paragraphsFromText(req.file.buffer.toString("utf8"));
      else return res.status(400).json({ error: "Supported files: PDF, Word (.docx), .txt and .md." });
    } else if (url?.trim()) {
      ({ title, paragraphs: raw } = await paragraphsFromUrl(url.trim()));
    } else if (text?.trim()) {
      raw = paragraphsFromText(text);
    } else {
      return res.status(400).json({ error: "Give me a file, a web address or some text." });
    }

    const paragraphs = segment(raw);
    if (!paragraphs.length) {
      return res.status(422).json({
        error: "No text found. If this is a scanned PDF, it contains images of pages rather than text.",
      });
    }

    const result = DEMO
      ? demoAnalyze(paragraphs, bulletproof)
      : await analyze(paragraphs, purpose?.trim(), bulletproof);
    res.json({ title, paragraphs, ...result });
  } catch (err) {
    console.error(err);
    let error = err.message || "Something went wrong.";
    let status = 500;
    if (err instanceof Anthropic.AuthenticationError) {
      error = "The Anthropic API key is missing or not valid. Set ANTHROPIC_API_KEY in the .env file.";
    } else if (err instanceof Anthropic.RateLimitError) {
      error = "The AI service is busy (rate limit). Try again in a moment.";
      status = 429;
    } else if (err instanceof Anthropic.APIConnectionError) {
      error = "Could not reach the AI service.";
      status = 502;
    } else if (err instanceof Anthropic.APIError) {
      error = `The AI service returned an error: ${err.message}`;
      status = 502;
    } else if (/api.?key|authToken|credentials/i.test(error)) {
      error = "No Anthropic API key is set. Add ANTHROPIC_API_KEY to the .env file.";
    }
    res.status(status).json({ error });
  }
});

// "I don't understand": a plain-words explanation of one red passage. The page
// sends the passage and the paragraph around it; nothing is kept on the server.
app.post("/api/explain", express.json({ limit: "200kb" }), async (req, res) => {
  try {
    // Either the owner (password) or someone reading a document the owner shared.
    if (!authorized(req)) {
      if (!validShare(req.body?.share)) return res.status(401).json({ error: "Explanations are not available for this document." });
      if (!allow(`explain:${req.body.share.token}`, 60)) return res.status(429).json({ error: "Too many explanations asked for this document. Try again later." });
    }
    const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const passage = clip(req.body?.passage, 4000);
    if (!passage) return res.status(400).json({ error: "No passage to explain." });
    const input = { passage, context: clip(req.body?.context, 8000), note: clip(req.body?.note, 600), purpose: clip(req.body?.purpose, 600),
      previous: (Array.isArray(req.body?.previous) ? req.body.previous : []).slice(0, 3).map((p) => clip(p, 2000)).filter(Boolean) };
    const explanation = DEMO
      ? `Demo mode${input.previous.length ? ` (explanation ${input.previous.length + 1})` : ""}: the AI would explain this passage in plain words here.${input.note ? ` Why it was flagged: ${input.note}` : ""}`
      : await explain(input);
    res.json({ explanation });
  } catch (err) {
    console.error(err);
    const busy = err instanceof Anthropic.RateLimitError;
    res.status(busy ? 429 : 502).json({ error: busy ? "The AI service is busy. Try again in a moment." : "Could not get an explanation. Try again." });
  }
});

// The owner asks for a token before sending a document to someone.
app.post("/api/share", express.json({ limit: "10kb" }), (req, res) => {
  const hash = String(req.body?.hash || "");
  if (!/^[0-9a-f]{64}$/.test(hash)) return res.status(400).json({ error: "No document to share." });
  res.json({ token: shareToken(hash) });
});

// A certificate of reading. The page reports what happened; the server adds
// the time and signs the lot.
app.post("/api/certificate", express.json({ limit: "20kb" }), (req, res) => {
  if (!allow(`cert:${req.ip}`, 40)) return res.status(429).json({ error: "Too many certificates. Try again later." });
  const b = req.body || {};
  const text = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  const count = (v) => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : 0);
  if (!text(b.title, 200) || !/^[0-9a-f]{64}$/.test(b.hash || "")) return res.status(400).json({ error: "Nothing to certify." });
  const data = {
    v: 1, title: text(b.title, 200), signer: text(b.signer, 80), by: text(b.by, 80), hash: b.hash.slice(0, 16),
    red: count(b.red), ok: Math.min(count(b.ok), count(b.red)), aside: Math.min(count(b.aside), count(b.red)),
    q: count(b.q), asked: count(b.asked), mins: count(b.mins), at: new Date().toISOString(),
  };
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  res.json({ id: `${body}.${signature(`cert:${body}`)}` });
});
app.get("/api/certificate/:id", (req, res) => {
  const [body, sig] = String(req.params.id).split(".");
  if (!body || !same(sig, signature(`cert:${body}`))) return res.status(404).json({ valid: false });
  try { res.json({ valid: true, data: JSON.parse(Buffer.from(body, "base64url").toString()) }); }
  catch { res.status(404).json({ valid: false }); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Glasspaper is running at http://localhost:${port}${DEMO ? " (demo mode, no AI)" : ""}`);
});
