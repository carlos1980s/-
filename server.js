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
if (PASSWORD) {
  const hash = (v) => crypto.createHash("sha256").update(v).digest();
  app.use((req, res, next) => {
    const [scheme, encoded] = (req.headers.authorization || "").split(" ");
    const given = scheme === "Basic" ? Buffer.from(encoded || "", "base64").toString().split(":").slice(1).join(":") : "";
    if (crypto.timingSafeEqual(hash(given), hash(PASSWORD))) return next();
    res.set("WWW-Authenticate", 'Basic realm="Glasspaper"').status(401).send("Password required.");
  });
}

const dir = (p) => new URL(p, import.meta.url).pathname;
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

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Glasspaper is running at http://localhost:${port}${DEMO ? " (demo mode, no AI)" : ""}`);
});
