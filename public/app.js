const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};
const show = (which) => {
  for (const id of ["start", "busy", "reader"]) $(id).hidden = id !== which;
  document.body.dataset.view = which;
  $("new").hidden = which !== "reader";
};

fetch("/api/config").then((r) => r.json()).then((c) => { $("demo").hidden = !c.demo; });

// File picking and drag and drop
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
  const bulletproof = $("bulletproof").checked;
  const data = new FormData();
  if (source === "file" && $("file").files[0]) data.append("file", $("file").files[0]);
  if (source === "link") data.append("url", $("url").value);
  if (source === "text") data.append("text", $("text").value);
  data.append("purpose", $("purpose").value);
  data.append("bulletproof", bulletproof ? "1" : "0");

  show("busy");
  try {
    const res = await fetch("/api/preread", { method: "POST", body: data });
    const body = await res.json().catch(() => ({ error: "The server gave an unreadable answer." }));
    if (!res.ok) throw new Error(body.error);
    show("reader");
    render(body, bulletproof);
    window.scrollTo(0, 0);
  } catch (err) {
    $("error").textContent = err.message || "Something went wrong.";
    $("error").hidden = false;
    show("start");
  }
});

$("new").addEventListener("click", () => {
  $("form").reset();
  setFile();
  show("start");
});

for (const box of document.querySelectorAll(".legend input")) {
  box.addEventListener("change", () => {
    document.body.classList.toggle(`hide-${box.dataset.level}`, !box.checked);
  });
}

// ---- 3D ----------------------------------------------------------------
// Depth is used to make the document easier to read, not to decorate it.
// Important paragraphs sit nearer the reader (larger, brighter) and background
// ones sit further away (smaller, dimmer). The paragraph at the middle of the
// screen is "in focus": it comes forward to full clarity whatever its level.
const stage = $("doc");

function placeCamera() {
  if ($("reader").hidden) return;
  // Keep the vanishing point at the middle of the screen while scrolling.
  const y = innerHeight / 2 - stage.getBoundingClientRect().top;
  stage.parentElement.style.perspectiveOrigin = `50% ${y}px`;
  stage.style.transformOrigin = `50% ${y}px`;
  // Find the paragraph being read: bring it into focus and light up its block on the map.
  const mid = innerHeight / 2;
  let at = null, best = Infinity;
  for (const p of stage.children) {
    const r = p.getBoundingClientRect();
    if (r.bottom < 0) continue;
    if (r.top > innerHeight) break;
    const d = r.top > mid ? r.top - mid : r.bottom < mid ? mid - r.bottom : 0;
    if (d < best) { best = d; at = p; }
  }
  if (at && !at.classList.contains("focus")) {
    stage.querySelector("p.focus")?.classList.remove("focus");
    document.querySelector(".tower.here")?.classList.remove("here");
    at.classList.add("focus");
    at.tower?.classList.add("here");
  }
}
addEventListener("scroll", placeCamera, { passive: true });
addEventListener("resize", placeCamera);
// The map: a small city where each paragraph is a block and its height is its importance.
let turn = 35;
function buildMap(paraEls, zones) {
  const map = $("map");
  const rank = { none: 0, background: 1, main: 2, critical: 3 };
  const group = Math.ceil(paraEls.length / 260); // very long documents: several paragraphs per block
  const blocks = [];
  for (let i = 0; i < paraEls.length; i += group) {
    const zone = zones.slice(i, i + group).sort((a, b) => rank[b] - rank[a])[0];
    blocks.push({ zone, first: paraEls[i], all: paraEls.slice(i, i + group) });
  }
  const cols = Math.max(3, Math.ceil(Math.sqrt(blocks.length * 1.8)));
  const city = el("div", "city");
  city.style.setProperty("--cols", cols);
  city.style.setProperty("--s", Math.max(0.55, Math.min(2.4, 300 / (cols * 22))));
  city.style.setProperty("--rz", `${turn}deg`);
  blocks.forEach((b, n) => {
    const tower = el("div", `tower ${b.zone}`);
    tower.style.transitionDelay = `${Math.min(n * 12, 900)}ms`;
    tower.title = b.first.textContent.trim().slice(0, 90);
    tower.append(el("i", "roof"), el("i", "front"), el("i", "side"));
    for (const p of b.all) p.tower = tower;
    tower.addEventListener("click", () => {
      if (map.dragged) return;
      b.first.scrollIntoView({ behavior: "smooth", block: "center" });
      b.first.classList.add("pulse");
      setTimeout(() => b.first.classList.remove("pulse"), 1800);
    });
    city.append(tower);
  });
  map.replaceChildren(city);
  requestAnimationFrame(() => requestAnimationFrame(() => city.classList.add("up")));

  map.onpointerdown = (e) => {
    const x0 = e.clientX, t0 = turn;
    map.dragged = false;
    const move = (m) => {
      if (Math.abs(m.clientX - x0) > 4) map.dragged = true;
      turn = Math.max(8, Math.min(80, t0 + (m.clientX - x0) * 0.4));
      city.style.setProperty("--rz", `${turn}deg`);
    };
    const stop = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", stop); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
  };
}

function flash(els) {
  els[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
  for (const m of els) {
    m.classList.add("flash");
    setTimeout(() => m.classList.remove("flash"), 1600);
  }
}

function render({ title, summary, paragraphs, highlights, questions = [] }, bulletproof) {
  $("title").textContent = title;
  $("summary").textContent = summary;

  const bySentence = new Map();
  highlights.forEach((h, i) => {
    for (let s = h.from; s <= h.to; s++) bySentence.set(s, i);
  });

  const doc = $("doc");
  doc.replaceChildren();
  const marks = new Map(); // highlight index -> its <mark> elements
  const sentenceEls = new Map(); // sentence id -> element, for "show me in the text"
  const rank = { background: 1, main: 2, critical: 3 };
  const paraEls = [];
  const zones = [];
  for (const para of paragraphs) {
    const p = el("p");
    // The paragraph becomes a zone in the colour of its most important highlight.
    const zone = para.sentences
      .map((s) => highlights[bySentence.get(s.id)]?.level)
      .filter(Boolean)
      .sort((a, b) => rank[b] - rank[a])[0];
    if (zone) p.className = `zone zone-${zone}`;
    paraEls.push(p);
    zones.push(zone || "none");
    for (const s of para.sentences) {
      const i = bySentence.get(s.id);
      const node = el(i === undefined ? "span" : "mark", highlights[i]?.level, s.text);
      if (highlights[i]?.note) node.title = highlights[i].note;
      p.append(node, " ");
      sentenceEls.set(s.id, node);
      if (i !== undefined) {
        if (!marks.has(i)) marks.set(i, []);
        marks.get(i).push(node);
      }
    }
    doc.append(p);
  }

  buildMap(paraEls, zones);
  placeCamera();

  // Bulletproof state: which red passages are signed, which questions are answered.
  const critical = highlights.map((h, i) => [h, i]).filter(([h]) => h.level === "critical");
  const signed = new Set();
  const answered = new Set();
  const signer = $("signer");
  signer.value = "";
  $("bp").hidden = !bulletproof;
  $("quiz").hidden = !bulletproof || !questions.length;
  $("done").hidden = true;

  const update = () => {
    if (!bulletproof) return;
    const allSigned = signed.size === critical.length;
    $("bp-progress").textContent =
      `Signed ${signed.size} of ${critical.length} red passages` +
      (questions.length ? ` · ${answered.size} of ${questions.length} questions answered` : "");
    $("quiz-locked").hidden = allSigned;
    $("questions").hidden = !allSigned;
    for (const b of document.querySelectorAll(".sign")) b.disabled = !signer.value.trim();
    const done = allSigned && answered.size === questions.length;
    $("done").hidden = !done;
    if (done) {
      $("done").textContent =
        `Bulletproof ✓  ${signer.value.trim()} signed ${critical.length} red ` +
        `passage${critical.length === 1 ? "" : "s"} and answered ${questions.length} ` +
        `question${questions.length === 1 ? "" : "s"} correctly on ${new Date().toLocaleString()}.`;
    }
  };
  signer.oninput = update;

  const text = new Map(paragraphs.flatMap((p) => p.sentences.map((s) => [s.id, s.text])));
  for (const level of ["critical", "main", "background"]) {
    const items = highlights.map((h, i) => [h, i]).filter(([h]) => h.level === level);
    $(`n-${level}`).textContent = items.length;
    const list = $(`${level}-list`);
    if (!list) continue;
    list.replaceChildren();
    if (!items.length) {
      list.append(el("li", "none", level === "critical" ? "Nothing flagged." : "None."));
    }
    for (const [h, i] of items) {
      const li = el("li");
      li.append(el("span", "note", h.note || "(no note)"), el("span", "quote", text.get(h.from)));
      li.addEventListener("click", () => flash(marks.get(i) || []));
      if (bulletproof && level === "critical") {
        const sign = el("button", "sign", "Sign");
        sign.type = "button";
        sign.title = "Enter your name above first";
        sign.addEventListener("click", (e) => {
          e.stopPropagation();
          signed.add(i);
          const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          sign.replaceWith(el("span", "signed", `✓ Signed by ${signer.value.trim()} at ${time}`));
          li.classList.add("is-signed");
          for (const m of marks.get(i) || []) {
            m.classList.add("signed");
            const p = m.parentElement;
            p.classList.toggle("all-signed", !p.querySelector("mark.critical:not(.signed)"));
            if (p.tower) p.tower.classList.toggle("signed", p.classList.contains("all-signed"));
          }
          update();
        });
        li.append(sign);
      }
      list.append(li);
    }
  }

  // Questions: a wrong answer can be retried; a right one shows the explanation.
  const box = $("questions");
  box.replaceChildren();
  questions.forEach((q, n) => {
    const div = el("div", "q");
    div.append(el("h3", "", `${n + 1}. ${q.question}`));
    const feedback = el("p", "feedback");
    const where = el("a", "", "Show me in the text");
    where.addEventListener("click", () => flash([sentenceEls.get(q.sentence)].filter(Boolean)));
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
          feedback.replaceChildren("Not quite. Read the passage again and try another answer. ", where);
        }
      });
      return b;
    });
    div.append(...buttons, feedback);
    box.append(div);
  });

  update();
}
