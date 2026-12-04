const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};
const show = (which) => {
  for (const id of ["start", "busy", "reader", "cert"]) $(id).hidden = id !== which;
  document.body.dataset.view = which;
};
const RANK = { none: 0, background: 1, main: 2, critical: 3 };

// ---- Sharing ---------------------------------------------------------------
// The document on screen: { title, paragraphs, highlights, questions }, plus
// `by` and `share` when it was sent by someone else.
let current = null;
const toB64u = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64u = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function gzip(bytes, unzip) {
  const stream = new Blob([bytes]).stream().pipeThrough(unzip ? new DecompressionStream("gzip") : new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// A whole marked document, squeezed into text that fits in a link.
async function pack(value) {
  const raw = new TextEncoder().encode(JSON.stringify(value));
  try { return `z${toB64u(await gzip(raw))}`; } catch { return `j${toB64u(raw)}`; }
}
async function unpack(text) {
  const bytes = fromB64u(text.slice(1));
  return JSON.parse(new TextDecoder().decode(text[0] === "z" ? await gzip(bytes, true) : bytes));
}
// The fingerprint of a document's text: the same text always gives the same one.
async function fingerprint(paragraphs) {
  const text = paragraphs.map((p) => p.sentences.map((x) => x.text).join(" ")).join("\n");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Hand a link to the phone's share sheet, or copy it where there is none.
async function handOver(title, text, url, note) {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); note.textContent = "Sent."; return; }
    catch (err) { if (err.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); note.textContent = "Link copied. Paste it into a message or an email."; }
  catch { note.textContent = `Copy this link: ${url}`; }
}
const postJson = async (path, body) => {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
};



// ---- Start page ----------------------------------------------------------
const drop = $("drop");
const setFile = () => {
  const f = $("file").files[0];
  $("droplabel").textContent = f ? f.name : "Drop a PDF or Word file";
  drop.classList.toggle("has", !!f);
};
$("file").addEventListener("change", setFile);
for (const ev of ["dragenter", "dragover"]) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
}
for (const ev of ["dragleave", "drop"]) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); });
}
drop.addEventListener("drop", (e) => {
  if (e.dataTransfer.files.length) { $("file").files = e.dataTransfer.files; setFile(); }
});

// File / Link / Text tabs: only the visible one is sent.
let source = "file";
let purpose = ""; // why the reader is reading; sent along when they ask for an explanation
for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => {
    source = tab.dataset.tab;
    for (const t of document.querySelectorAll(".tab")) t.classList.toggle("on", t === tab);
    for (const p of document.querySelectorAll(".panel")) p.hidden = p.dataset.panel !== source;
  });
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").hidden = true;
  const withSignOff = true; // bulletproof mode is always on
  purpose = $("purpose").value.trim();
  const data = new FormData();
  if (source === "file" && $("file").files[0]) data.append("file", $("file").files[0]);
  if (source === "link") data.append("url", $("url").value);
  if (source === "text") data.append("text", $("text").value);
  data.append("purpose", $("purpose").value);
  data.append("bulletproof", withSignOff ? "1" : "0");

  $("newdoc").close();
  show("busy");
  try {
    const res = await fetch("/api/preread", { method: "POST", body: data });
    const body = await res.json().catch(() => ({ error: "The server gave an unreadable answer." }));
    if (!res.ok) throw new Error(body.error);
    show("reader");
    current = body;
    render(body, withSignOff);
    window.scrollTo(0, 0);
  } catch (err) {
    console.error(err);
    $("error").textContent = err.message || "Something went wrong.";
    $("error").hidden = false;
    show("start");
    $("newdoc").showModal();
  }
});

$("new").addEventListener("click", () => $("newdoc").showModal());
$("info").addEventListener("click", () => $("bp-info").showModal());
for (const d of document.querySelectorAll("dialog")) {
  // a tap on the dimmed area around a dialog closes it
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.querySelector(".dialog-close")?.addEventListener("click", () => d.close());
}

// The welcome page shows a ready-made example: a short tenancy agreement,
// pre-read by hand in the same shape the AI returns.
const SAMPLE = (() => {
  let id = 0;
  const paragraphs = [
    ["This agreement is made between the Landlord and the Tenant for the flat at 14 Mill Lane.", "The building was converted into four flats in 1998 and has been let ever since."],
    ["The tenancy runs for twelve months from 1 March.", "The Tenant shall pay rent of $1,450 per month, due on the first day of each month.", "A late fee of $75 applies if rent is more than five days late."],
    ["A deposit of two months' rent is held by the Landlord.", "Deductions may be made for damage beyond normal wear, and are listed in writing."],
    ["The Tenant keeps the flat clean and reports faults promptly.", "Shelves and pictures may be put up with consent.", "A penalty of $200 applies for alterations made without consent."],
    ["Either party may end the tenancy by giving 60 days' written notice.", "The Landlord may terminate at once if rent is more than 30 days overdue.", "Keys are returned on the last day."],
  ].map((sentences) => ({ sentences: sentences.map((text) => ({ id: id++, text })) }));
  return {
    title: "Tenancy agreement (example)",
    summary: "A twelve-month let of a flat. What matters to you as the tenant: $1,450 rent due on the 1st with a $75 late fee after five days, a deposit of two months' rent, a $200 penalty for unapproved alterations, and 60 days' notice to leave.",
    paragraphs,
    highlights: [
      { from: 1, to: 1, level: "background", note: "History of the building; nothing you need to act on." },
      { from: 2, to: 2, level: "main", note: "The length of the tenancy and its start date." },
      { from: 3, to: 4, level: "critical", note: "Your core obligation: $1,450 on the 1st, and a $75 fee after only five days." },
      { from: 5, to: 5, level: "main", note: "The deposit is $2,900, two months of rent." },
      { from: 9, to: 9, level: "critical", note: "Get consent before changing anything: the penalty is $200." },
      { from: 10, to: 10, level: "main", note: "How either side ends the tenancy." },
      { from: 11, to: 11, level: "critical", note: "The landlord can end the tenancy immediately if rent is 30 days overdue." },
    ],
    questions: [
      { question: "When does the late fee apply, and how much is it?", options: ["$75 after five days", "$200 after five days", "$75 after thirty days", "There is no late fee"], answer: 0, sentence: 4, explanation: "Rent more than five days late costs an extra $75." },
      { question: "How much notice must you give to leave?", options: ["30 days", "60 days in writing", "Twelve months", "None"], answer: 1, sentence: 10, explanation: "Either party gives 60 days' written notice." },
      { question: "What happens if you alter the flat without consent?", options: ["Nothing", "You lose the deposit", "A $200 penalty", "The tenancy ends"], answer: 2, sentence: 9, explanation: "Alterations without consent carry a $200 penalty." },
    ],
  };
})();
$("example").replaceChildren(buildPage(SAMPLE.paragraphs, SAMPLE.highlights, false).page);
$("open-example").addEventListener("click", () => {
  show("reader");
  current = SAMPLE;
  render(SAMPLE, true);
  window.scrollTo(0, 0);
});

// A press on a button counts when the finger lifts, without waiting for the
// phone to turn it into a click (some phone browsers drop that click when the
// page changed under the finger).
// One press does one thing: after a press has been handled, the click the
// phone sends afterwards is ignored everywhere, even if the page moved under
// the finger and that click would land on a different button.
let tapHandled = 0;
function onTap(button, action) {
  let down = null;
  button.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  button.addEventListener("pointercancel", () => { down = null; });
  button.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) return;
    down = null; tapHandled = Date.now(); action(e);
  });
  button.addEventListener("click", (e) => { if (Date.now() - tapHandled > 700) action(e); });
}

// ---- The reader -------------------------------------------------------------
// One continuous page. It lies tilted in space and the text that matters
// stands up out of it: red highest, yellow less, blue pressed into the surface.
// Three controls only: Glide, Sign off, Exit.
const reader = $("reader");
const stage = $("doc");
stage.addEventListener("animationend", (e) => { if (e.target === stage) stage.classList.remove("fly"); });
let paras = [];
let bulletproof = false;

// The page lies at a fixed 25 degrees and a fixed size.
onTap($("exit"), () => {
  setGlide(false);
  $("form").reset();
  setFile();
  show("start");
  window.scrollTo(0, 0);
});

// The page is tilted around the line across the middle of the screen, so
// scrolling feels like moving over a surface. The paragraph there is in focus.
// Where an element sits in the untilted layout, as a distance from the top of
// the screen. (The tilted boxes cannot be measured: far parts of a long page
// lie behind the camera.) The tilt turns around the middle of the screen, so
// what the layout puts there is what the reader sees there.
function layoutTop(e) {
  let y = -scrollY;
  for (let n = e; n; n = n.offsetParent) y += n.offsetTop;
  return y;
}
function placeCamera() {
  if (reader.hidden) return;
  const article = stage.parentElement;
  const y = innerHeight / 2 - layoutTop(article);
  const origin = `50% ${y}px`, pivot = `50% ${y - (layoutTop(stage) - layoutTop(article))}px`;
  // Written only when it changes: a tap must not touch the page's styles.
  if (article.style.perspectiveOrigin !== origin) article.style.perspectiveOrigin = origin;
  if (stage.style.transformOrigin !== pivot) stage.style.transformOrigin = pivot;
  const mid = innerHeight / 2;
  let at = null, best = Infinity;
  for (const p of paras) {
    const top = layoutTop(p), bottom = top + p.offsetHeight;
    if (bottom < 0) continue;
    if (top > innerHeight) break;
    const d = top > mid ? top - mid : bottom < mid ? mid - bottom : 0;
    if (d < best) { best = d; at = p; }
  }
  if (at && !at.classList.contains("focus")) {
    stage.querySelector("p.focus")?.classList.remove("focus");
    at.classList.add("focus");
  }
}
addEventListener("scroll", placeCamera, { passive: true });
addEventListener("resize", placeCamera);
// Some phone browsers (apps that open links in their own window) do not report
// every scroll. The page must still follow, or the text grows as it moves away
// from where the tilt was last set. So the position is also checked on every
// frame, and the scroll-driven checks below run from here too.
const seen = { y: -1, h: -1 };
function follow() {
  requestAnimationFrame(follow);
  if (reader.hidden || (scrollY === seen.y && innerHeight === seen.h)) return;
  seen.y = scrollY; seen.h = innerHeight;
  placeCamera();
  gate();
  atEnd();
}
requestAnimationFrame(follow);

// Glide: the page scrolls by itself and the speed follows the relief. It
// hurries over ordinary and background text, slows on main points, crawls past
// red ones, and stops at each unsigned red passage until its tick is tapped.
const PACE = { none: 46, background: 84, main: 19, critical: 12 }; // pixels per second
const glide = { on: false, speed: 0, y: 0, last: 0, stopped: new Set(), waiting: false };
function setGlide(on) {
  if (on === glide.on) return;
  glide.on = on;
  $("glide").setAttribute("aria-pressed", on);
  $("glide").querySelector("span").textContent = on ? "Stop" : "Glide";
  if (!on) return;
  glide.waiting = false;
  glide.y = scrollY; glide.speed = 0; glide.last = performance.now();
  requestAnimationFrame(glideStep);
}
function glideStep(now) {
  if (!glide.on) return;
  const dt = Math.min(0.1, (now - glide.last) / 1000);
  glide.last = now;
  const p = stage.querySelector("p.focus");
  const zone = p?.zone || "none";
  if (bulletproof && p && !glide.stopped.has(p) && p.querySelector(".w.critical:not(.signed)")) {
    glide.stopped.add(p);
    setGlide(false);
    glide.waiting = true; // tapping the tick carries on
    return;
  }
  glide.speed += (PACE[zone] - glide.speed) * Math.min(1, dt * 2.5);
  glide.y += glide.speed * dt;
  const end = layoutTop(stage) + stage.offsetHeight < innerHeight * 0.55 || glide.y >= document.documentElement.scrollHeight - innerHeight;
  window.scrollTo(0, glide.y);
  if (end) return setGlide(false);
  requestAnimationFrame(glideStep);
}
onTap($("glide"), () => setGlide(!glide.on));
for (const type of ["wheel", "touchmove"]) addEventListener(type, () => { setGlide(false); glide.waiting = false; }, { passive: true });
addEventListener("keydown", (e) => {
  if (reader.hidden || $("sheet").open || e.target.matches("input, textarea, button")) return;
  if (e.key === " ") { e.preventDefault(); setGlide(!glide.on); }
  else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key)) setGlide(false);
});

// Reading time for the ticks: a red passage counts as read once it has sat in
// the middle band of the screen for twenty seconds.
let ticks = [];
const TICK_AFTER = 7; // seconds a red passage must be in view before its tick appears
setInterval(() => {
  if (document.hidden || reader.hidden || $("sheet").open) return;
  for (const t of ticks) {
    if (t.btn.classList.contains("ripe")) continue;
    const y = layoutTop(t.first) + t.first.offsetHeight / 2;
    if (y < innerHeight * 0.15 || y > innerHeight * 0.8) continue;
    t.seen += 0.25;
    if (t.seen >= t.need) { t.btn.classList.add("ripe"); t.ask.classList.add("ripe"); }
  }
}, 250);

// The gate: in bulletproof mode the page cannot be scrolled past a red passage
// until its tick has been tapped. Trying to shows the tick and a warning.
let warned = 0;
function gate() {
  if (reader.hidden || !bulletproof) return;
  const t = ticks.find((t) => !t.btn.classList.contains("done"));
  if (!t) return;
  const top = layoutTop(t.first) + scrollY;
  const tickBottom = layoutTop(t.btn) + scrollY + t.btn.offsetHeight;
  const limit = Math.max(0, top - innerHeight * 0.3, tickBottom - innerHeight * 0.7);
  if (scrollY <= limit + 1) return;
  window.scrollTo(0, limit);
  if (glide.on) { setGlide(false); glide.waiting = true; }
  t.btn.classList.add("ripe", "nudge");
  t.ask.classList.add("ripe");
  setTimeout(() => t.btn.classList.remove("nudge"), 700);
  if (Date.now() - warned > 2500) {
    warned = Date.now();
    toast("Confirm the red passage first: tap ✓ to carry on, or ✕ if you don't understand it.", true);
  }
}
addEventListener("scroll", gate, { passive: true });

// Sign off appears once the reader has reached the end of the document.
function atEnd() {
  if (reader.hidden || !bulletproof || !$("signoff").hidden) return;
  if (ticks.some((t) => !t.btn.classList.contains("done"))) return; // red passages come first
  const max = document.documentElement.scrollHeight - innerHeight;
  if (scrollY >= max - 40 || layoutTop(stage) + stage.offsetHeight < innerHeight * 0.75) {
    $("signoff").hidden = false;
    $("signoff").classList.add("arrive");
  }
}
addEventListener("scroll", atEnd, { passive: true });

// Quiet photographs far behind the page, changing once a minute.
const scenes = [...document.querySelectorAll(".scene img")];
let scene = 0;
setInterval(() => {
  if (document.hidden || reader.hidden) return;
  scene = (scene + 1) % scenes.length;
  scenes.forEach((img, i) => img.classList.toggle("on", i === scene));
}, 60000);

function flash(els) {
  els[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
  for (const m of els) {
    m.classList.add("flash");
    setTimeout(() => m.classList.remove("flash"), 1800);
  }
}

// The AI's note on a highlighted sentence, shown when the sentence is tapped.
let toastTimer;
function toast(text, warning = false) {
  const t = $("toast");
  t.textContent = text;
  t.classList.toggle("warning", warning);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}
$("toast").addEventListener("click", () => { $("toast").hidden = true; });

// The paragraph a passage sits in, with a few before and one after, so the
// explanation can use the amounts and names the passage refers to.
function around(p) {
  if (!p) return "";
  const all = paras.length ? paras : [p], at = Math.max(0, all.indexOf(p));
  return all.slice(Math.max(0, at - 3), at + 2).map((x) => x.textContent.trim()).join("\n\n");
}

// "I don't understand": ask the AI to explain one passage in plain words.
// Explanations are kept for the visit, so asking twice costs nothing.
const explained = new Map(); // passage -> the explanations given so far
const ROUNDS = 3;             // after this many, the honest answer is "ask a person"
let explainer = null;         // { input, pass } for the passage in the panel
function showExplanation() {
  const out = $("explainer-text"), given = explained.get(explainer.input.passage) || [];
  out.classList.remove("failed", "waiting");
  out.textContent = given.at(-1) || "";
  $("explainer-round").textContent = given.length > 1 ? `Another way to put it (${given.length} of ${ROUNDS})` : "";
  $("explainer-again").disabled = false;
  $("explainer-again").hidden = given.length >= ROUNDS;
  $("explainer-aside").textContent = given.length >= ROUNDS
    ? "Still not clear: carry on, I will ask someone"
    : "Carry on, I will ask someone";
}
async function fetchExplanation() {
  const { input } = explainer, out = $("explainer-text");
  const given = explained.get(input.passage) || [];
  out.classList.remove("failed");
  out.classList.add("waiting");
  out.textContent = given.length ? "Trying another way…" : "Putting it in plain words…";
  $("explainer-again").disabled = true;
  try {
    const res = await fetch("/api/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, previous: given, share: current?.share }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.explanation) throw new Error(body.error || "Could not get an explanation. Try again.");
    explained.set(input.passage, [...given, body.explanation]);
    if (explainer?.input === input) showExplanation();
  } catch (err) {
    if (explainer?.input !== input) return;
    out.classList.remove("waiting");
    out.classList.add("failed");
    out.textContent = `${err.message}${!given.length && input.note ? ` Meanwhile, why it was flagged: ${input.note}` : ""}`;
    $("explainer-again").disabled = false;
    $("explainer-again").hidden = false;
  }
}
function explainPassage(input, pass) {
  explainer = { input, pass };
  $("explainer-passage").textContent = input.passage;
  $("explainer-round").textContent = "";
  $("explainer-again").hidden = false;
  $("explainer").showModal();
  $("explainer").scrollTop = 0;
  if (explained.has(input.passage)) showExplanation(); else fetchExplanation();
}
onTap($("explainer-ok"), () => { $("explainer").close(); explainer?.pass(true); });
onTap($("explainer-again"), () => { fetchExplanation(); $("explainer").scrollTop = 0; });
onTap($("explainer-aside"), () => { $("explainer").close(); explainer?.pass(false); });
// Tapping outside the panel also goes back to the document.
$("explainer").addEventListener("click", (e) => { if (e.target === $("explainer") && Date.now() - tapHandled > 700) $("explainer").close(); });
// Back on the document, the passage that was explained is where the reader left it.
let explainedFrom = null;
$("explainer").addEventListener("close", () => {
  if (!explainedFrom || reader.hidden) return;
  const y = layoutTop(explainedFrom); // where it sits on the screen now
  if (y < innerHeight * 0.1 || y > innerHeight * 0.7) window.scrollTo(0, Math.max(0, scrollY + y - innerHeight * 0.35));
});

const sheet = $("sheet");
onTap($("signoff"), () => { setGlide(false); sheet.showModal(); sheet.scrollTop = 0; });
$("sheet-close").addEventListener("click", () => sheet.close());

// Build the page: paragraphs of plain sentences and raised word blocks.
function buildPage(paragraphs, highlights, notes) {
  const bySentence = new Map();
  highlights.forEach((h, i) => {
    for (let s = h.from; s <= h.to; s++) bySentence.set(s, i);
  });
  const marks = new Map(); // highlight index -> its word blocks
  const sentenceEls = new Map(); // sentence id -> its elements, for "show me in the text"
  let words = 0;
  const page = el("section", "region");
  for (const para of paragraphs) {
    const p = el("p");
    // The paragraph takes the level of its most important highlight; Glide paces by it.
    p.zone = para.sentences
      .map((s) => highlights[bySentence.get(s.id)]?.level)
      .filter(Boolean)
      .sort((a, b) => RANK[b] - RANK[a])[0] || "none";
    for (const s of para.sentences) {
      words += s.text.split(/\s+/).length;
      const i = bySentence.get(s.id);
      if (i === undefined) {
        const span = el("span", "", s.text + " ");
        p.append(span);
        sentenceEls.set(s.id, [span]);
        continue;
      }
      const h = highlights[i];
      // Each word is its own block so that the raised sentence can wrap over lines.
      const parts = s.text.split(" ");
      const blocks = parts.map((w, k) => {
        const b = el("b", `w ${h.level}`, w + " ");
        if (k === 0) b.classList.add("first");
        if (k === parts.length - 1) b.classList.add("last");
        if (notes && h.note) b.addEventListener("click", () => toast(h.note));
        return b;
      });
      p.append(...blocks);
      sentenceEls.set(s.id, blocks);
      if (!marks.has(i)) marks.set(i, []);
      marks.get(i).push(...blocks);
    }
    page.append(p);
  }
  return { page, marks, sentenceEls, words };
}

// ---- Render a pre-read ------------------------------------------------------
function render({ title, paragraphs, highlights, questions = [] }, withSignOff) {
  bulletproof = withSignOff;
  const started = Date.now(), askedAbout = new Set(), sentBy = current?.by || "";
  $("signoff").hidden = true; // appears at the end of the document
  $("send").hidden = !!sentBy;  // a document someone sent you is signed, not passed on
  $("cert-actions").hidden = true;
  $("done").hidden = true;
  $("sheet-end").hidden = false;
  $("signer").placeholder = sentBy ? "Your name" : "Your name (optional)";
  $("title").textContent = title;
  glide.stopped.clear();
  $("toast").hidden = true;

  const { page, marks, sentenceEls, words } = buildPage(paragraphs, highlights, true);
  paras = [...page.children];
  stage.replaceChildren(page);

  const count = (level) => highlights.filter((h) => h.level === level).length;
  const counts = $("counts");
  counts.replaceChildren();
  for (const [level, label] of [["critical", "to check"], ["main", "main points"], ["background", "background"]]) {
    const item = el("span");
    item.append(el("i", `dot ${level}`), ` ${count(level)} ${label}`);
    counts.append(item);
  }
  counts.append(el("span", "", `${Math.max(1, Math.round(words / 230))} min read`));

  // Signing: each red passage carries a porcelain tick that appears once the
  // passage has been in front of the reader long enough to have been read.
  const critical = highlights.map((h, i) => [h, i]).filter(([h, i]) => h.level === "critical" && marks.has(i));
  const signed = new Set();
  const unclear = new Set(); // red passages the reader set aside as not understood
  const answered = new Set();
  let signedOff = false;
  ticks = (bulletproof ? critical : []).map(([, i]) => {
    const blocks = marks.get(i);
    const btn = el("button", "tick");
    btn.type = "button";
    btn.title = "I have read this";
    btn.setAttribute("aria-label", "Mark this passage as read");
    // A passage is passed either as understood (the tick) or as set aside
    // ("I still don't understand, I will ask someone"): both let the reader go on.
    const pass = (understood) => {
      if (btn.classList.contains("done")) return;
      (understood ? signed : unclear).add(i);
      btn.classList.add("ripe", "done");
      btn.classList.toggle("aside", !understood);
      ask.classList.remove("ripe");
      for (const m of blocks) { m.classList.add("signed"); m.classList.toggle("unclear", !understood); }
      update();
      if ($("toast").classList.contains("warning")) $("toast").hidden = true;
      atEnd();
      if (glide.waiting) setGlide(true);
    };
    onTap(btn, () => pass(true));
    // Beside the tick, a cross: "I don't understand". It opens a plain-words
    // explanation of the passage; from there the reader can confirm it.
    const ask = el("button", "tick ask");
    ask.type = "button";
    ask.title = "I don't understand";
    ask.setAttribute("aria-label", "I don't understand this passage");
    onTap(ask, () => {
      setGlide(false);
      askedAbout.add(i);
      explainedFrom = blocks[0];
      explainPassage({
        passage: blocks.map((m) => m.textContent).join("").trim(),
        context: around(blocks[0].closest("p")),
        note: highlights[i].note || "",
        purpose,
      }, pass);
    });
    blocks.at(-1).after(btn, ask);
    return { i, btn, ask, first: blocks[0], need: TICK_AFTER, seen: 0 };
  });

  const update = () => {
    const left = critical.length - signed.size - unclear.size;
    const red = $("sheet-red");
    red.replaceChildren();
    if (!critical.length) red.textContent = "No red passages were flagged in this document.";
    else if (!left && !unclear.size) red.textContent = `You ticked all ${critical.length} red passages.`;
    else if (!left) {
      red.append(`You ticked ${signed.size} of ${critical.length} red passages and set ${unclear.size} aside as not understood. Ask someone about ${unclear.size === 1 ? "it" : "them"} before you rely on this document. `);
      const go = el("a", "", unclear.size === 1 ? "Show it" : "Show the first");
      go.addEventListener("click", () => { sheet.close(); flash(marks.get([...unclear][0])); });
      red.append(go);
    }
    else {
      red.append(`You ticked ${signed.size} of ${critical.length} red passages. `);
      const go = el("a", "", "Go to the next one");
      go.addEventListener("click", () => {
        sheet.close();
        const next = ticks.find((t) => !signed.has(t.i) && !unclear.has(t.i));
        flash(marks.get(next.i));
      });
      red.append(go);
    }
    $("confirm").disabled = answered.size < questions.length;
    $("confirm").textContent = answered.size < questions.length
      ? `Answer the questions to sign off (${answered.size}/${questions.length})`
      : "Sign off";
    const badge = $("signoff").querySelector("span");
    badge.textContent = signedOff ? "Signed" : "Sign off";
    $("signoff").classList.toggle("is-done", signedOff);
  };

  // Questions: a wrong answer can be retried; a right one shows the explanation.
  const box = $("questions");
  box.replaceChildren();
  questions.forEach((q, n) => {
    const div = el("div", "q");
    div.append(el("h3", "", `${n + 1}. ${q.question}`));
    const feedback = el("p", "feedback");
    const where = el("a", "", "Show me in the text");
    where.addEventListener("click", () => { sheet.close(); flash(sentenceEls.get(q.sentence) || []); });
    const buttons = q.options.map((opt, k) => {
      const b = el("button", "opt", opt);
      b.type = "button";
      b.addEventListener("click", () => {
        if (k === q.answer) {
          b.classList.add("right");
          for (const other of buttons) other.disabled = true;
          feedback.replaceChildren(`Correct. ${q.explanation} `, where);
          answered.add(n);
          update();
        } else {
          b.classList.add("wrong");
          b.disabled = true;
          feedback.replaceChildren("Not quite. Read it again and have another go. ", where);
        }
      });
      return b;
    });
    div.append(...buttons, feedback);
    box.append(div);
  });

  $("signer").value = "";
  $("sheet-end").hidden = false;
  $("done").hidden = true;
  $("confirm").onclick = async () => {
    const signer = $("signer").value.trim();
    if (sentBy && !signer) { $("signer").placeholder = "Your name is needed to sign"; $("signer").focus(); return; }
    signedOff = true;
    const who = signer || "You";
    $("done").textContent =
      `Signed off ✓  ${who} read "${title}", ticked ${signed.size} of ${critical.length} red ` +
      `passage${critical.length === 1 ? "" : "s"}${unclear.size ? ` (${unclear.size} set aside as not understood)` : ""} and answered ${questions.length} ` +
      `question${questions.length === 1 ? "" : "s"} correctly on ${new Date().toLocaleString()}.`;
    $("done").hidden = false;
    $("sheet-end").hidden = true;
    update();
    // The certificate: the same facts, signed by the server, behind a link.
    const note = $("cert-note");
    $("cert-actions").hidden = false;
    $("cert-send").hidden = $("cert-open").hidden = true;
    note.textContent = "Preparing your certificate…";
    try {
      const { id } = await postJson("/api/certificate", {
        title, signer, by: sentBy, hash: await fingerprint(paragraphs),
        red: critical.length, ok: signed.size, aside: unclear.size, q: questions.length,
        asked: askedAbout.size, mins: Math.max(1, Math.round((Date.now() - started) / 60000)),
      });
      const url = `${location.origin}/c/${id}`;
      $("cert-open").href = url;
      $("cert-send").textContent = sentBy ? `Send the certificate to ${sentBy}` : "Send the certificate";
      $("cert-send").onclick = () => handOver(`Certificate of reading: ${title}`, `${who === "You" ? "I" : who} read and signed off "${title}" on Glasspaper.`, url, note);
      $("cert-send").hidden = $("cert-open").hidden = false;
      note.textContent = sentBy ? `${sentBy} is waiting for this certificate.` : "Anyone with the link can see the certificate. It does not contain the document.";
    } catch (err) {
      note.textContent = `The certificate could not be made: ${err.message}`;
    }
  };
  update();
  placeCamera();
  // The flight over the sheet, once per opening.
  stage.classList.remove("fly");
  void stage.offsetWidth;
  stage.classList.add("fly");
  setTimeout(atEnd, 300); // a document that fits the screen is already at its end
}


// ---- Send a document for review ----------------------------------------------
// onTap, like the other bar buttons: a press that closed a panel above the bar must not also press the bar.
onTap($("send"), () => { setGlide(false); $("sender-note").textContent = ""; $("sender").showModal(); });
$("sender-go").addEventListener("click", async () => {
  const note = $("sender-note"), by = $("sender-name").value.trim();
  if (!current) return;
  note.textContent = "Making the link…";
  try {
    const hash = await fingerprint(current.paragraphs);
    const { token } = await postJson("/api/share", { hash });
    const payload = await pack({
      t: current.title, by, k: token,
      p: current.paragraphs.map((p) => p.sentences.map((x) => x.text)),
      h: current.highlights.map((h) => [h.from, h.to, h.level[0], h.note || ""]),
      q: current.questions || [],
    });
    const url = `${location.origin}/r#${payload}`;
    if (url.length > 60000) { note.textContent = "This document is too long to travel inside a link. Sending long documents needs storage on the server, which is not set up yet."; return; }
    await handOver(`Please read and sign: ${current.title}`, `${by || "Someone"} asks you to read and sign "${current.title}". Open the link, confirm the red passages, answer the questions and sign.`, url, note);
  } catch (err) { note.textContent = err.message; }
});

// ---- Arriving by a link ------------------------------------------------------
const LEVELS = { c: "critical", m: "main", b: "background" };
async function openShared(payload) {
  show("busy");
  try {
    const d = await unpack(payload);
    let id = 0;
    const paragraphs = d.p.map((sentences) => ({ sentences: sentences.map((text) => ({ id: id++, text })) }));
    current = {
      title: d.t, paragraphs, questions: d.q || [], by: d.by || "Someone",
      highlights: d.h.map(([from, to, level, note]) => ({ from, to, level: LEVELS[level], note })),
      share: { hash: await fingerprint(paragraphs), token: d.k },
    };
    show("reader");
    render(current, true);
    window.scrollTo(0, 0);
    toast(`${current.by} asks you to read and sign this document. Confirm each red passage, then sign off at the end.`);
  } catch (err) {
    console.error(err);
    show("start");
    $("error").textContent = "This link is incomplete or damaged. Ask the sender to send it again.";
    $("error").hidden = false;
    $("newdoc").showModal();
  }
}
async function openCertificate(id) {
  show("cert");
  const fact = (text) => $("cert-facts").append(el("li", "", text));
  const res = await fetch(`/api/certificate/${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({ valid: false }));
  $("cert-facts").replaceChildren();
  if (!res.valid) {
    $("cert-name").textContent = "Not valid";
    $("cert-line").textContent = "This certificate link was altered or is incomplete.";
    $("cert-title").textContent = "";
    $("cert-seal").textContent = "✕ Not issued by Glasspaper in this form";
    $("cert-seal").classList.add("bad");
    $("cert-print").textContent = "Ask the person who sent it for the original link.";
    return;
  }
  const c = res.data, when = new Date(c.at);
  document.title = `Certificate · ${c.title}`;
  $("cert-name").textContent = c.signer || "A reader";
  $("cert-line").textContent = "read and signed off";
  $("cert-title").textContent = c.title;
  fact(`${c.ok} of ${c.red} passage${c.red === 1 ? "" : "s"} needing care confirmed`);
  if (c.aside) fact(`${c.aside} set aside as not understood`);
  fact(`${c.q} question${c.q === 1 ? "" : "s"} about the document answered correctly`);
  if (c.asked) fact(`${c.asked} passage${c.asked === 1 ? "" : "s"} explained on request`);
  fact(`About ${c.mins} minute${c.mins === 1 ? "" : "s"} with the document`);
  if (c.by) fact(`Requested by ${c.by}`);
  $("cert-seal").textContent = `✓ Issued by Glasspaper on ${when.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })} at ${when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}, and unchanged since`;
  $("cert-print").textContent = `Document fingerprint ${c.hash.match(/.{4}/g).join(" ")}. This certificate records that the reader went through the document in Glasspaper, confirmed the passages an AI marked as needing care and answered questions about it. The marking is done by an AI and can miss things. It is not legal advice and not a signature on the document itself.`;
}
if (location.pathname.startsWith("/c/")) openCertificate(location.pathname.slice(3));
else if (location.pathname === "/r" && location.hash.length > 2) openShared(location.hash.slice(1));
