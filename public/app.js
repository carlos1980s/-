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
  $("side-toggle").hidden = which !== "reader";
};
const RANK = { none: 0, background: 1, main: 2, critical: 3 };
const pad = (n) => String(n).padStart(2, "0");

fetch("/api/config").then((r) => r.json()).then((c) => { $("demo").hidden = !c.demo; });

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
    console.error(err);
    $("error").textContent = err.message || "Something went wrong.";
    $("error").hidden = false;
    show("start");
  }
});

// The right-hand panel (filters, lists, signing) can be put away to leave only the page.
function setSide(open) {
  reader.classList.toggle("no-side", !open);
  $("side-toggle").setAttribute("aria-pressed", open);
  $("side-toggle").querySelector("span").textContent = open ? "Hide panel" : "Show panel";
  for (const land of document.querySelectorAll(".land")) fitLand(land);
  placeCamera();
}
$("side-toggle").addEventListener("click", () => setSide(reader.classList.contains("no-side")));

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

// ---- The document as a place ----------------------------------------------
// From above, the document is a landscape: each section is a district and each
// paragraph a block whose height is its importance. Clicking a district flies
// down into it, where its text is read up close; a small copy of the landscape
// stays in the corner to show where you are and to fly back out.
let regions = [];
let current = -1;
const reader = $("reader");
const stage = $("doc");

function buildLand(container, mini) {
  const ground = el("div", "ground");
  regions.forEach((r, n) => {
    const district = el("div", "district");
    const plot = el("div", "plot");
    plot.style.setProperty("--cols", Math.max(2, Math.ceil(Math.sqrt(r.paras.length * 1.7))));
    for (const p of r.paras) {
      const tower = el("div", `tower ${p.zone}`);
      tower.append(el("i", "roof"), el("i", "front"), el("i", "side"), el("i", "left"));
      p.towers.push(tower);
      if (!mini) {
        tower.title = p.textContent.trim().slice(0, 90);
        tower.addEventListener("click", (e) => { e.stopPropagation(); openRegion(n, p); });
      }
      plot.append(tower);
    }
    district.append(plot);
    if (!mini) {
      const label = el("div", "label");
      const stats = el("span", "stats");
      for (const level of ["critical", "main"]) {
        const count = r.paras.filter((p) => p.zone === level).length;
        if (count) stats.append(el("i", `dot ${level}`), ` ${count}  `);
      }
      stats.append(`${Math.max(1, Math.round(r.words / 230))} min`);
      label.append(el("b", "", pad(n + 1)), ` ${r.title}`, stats);
      district.append(label);
      district.addEventListener("click", () => openRegion(n));
    }
    (mini ? r.minis : r.districts).push(district);
    ground.append(district);
  });
  container.replaceChildren(ground);
  if (mini) container.onclick = closeRegion;
  fitLand(container);
}

// Scale the landscape so the whole document fits in its frame.
function fitLand(container) {
  const ground = container.firstElementChild;
  if (!ground || !container.clientWidth) return;
  const mini = container.classList.contains("mini");
  // On a narrow screen the landscape fits the width and grows as tall as it needs.
  const narrow = !mini && innerWidth <= 900;
  container.style.height = "";
  for (let pass = 0; pass < 4; pass++) {
    const s = Math.min(
      (container.clientWidth * 0.94) / ground.offsetWidth,
      narrow ? 9 : (container.clientHeight * 0.92) / (ground.offsetHeight * 0.6 + (mini ? 20 : 70)),
      mini ? 1 : 2.6,
    );
    ground.style.setProperty("--s", s.toFixed(3));
    if (narrow) container.style.height = `${ground.offsetHeight * s * 0.62 + 120}px`;
  }
}
addEventListener("resize", () => { fitLand($("land")); fitLand($("map")); placeCamera(); });

function openRegion(n, target) {
  if (n < 0 || n >= regions.length) return;
  setGlide(false);
  const land = $("land");
  const ground = land.firstElementChild;
  const fromLand = reader.dataset.mode === "land";
  const reveal = () => {
    current = n;
    setScene(n);
    regions.forEach((r, i) => {
      r.el.hidden = i !== n;
      for (const d of r.minis) d.classList.toggle("here", i === n);
    });
    $("region-num").textContent = `${pad(n + 1)} / ${pad(regions.length)}`;
    $("region-title").textContent = regions[n].title;
    const label = (i, arrow) => regions[i] ? (arrow === "←" ? `← ${pad(i + 1)} ${regions[i].title}` : `${pad(i + 1)} ${regions[i].title} →`) : "";
    $("prev").textContent = label(n - 1, "←");
    $("prev").hidden = n === 0;
    $("next").textContent = n === regions.length - 1 ? "↑ Whole document" : label(n + 1, "→");
    reader.dataset.mode = "read";
    fitLand($("map"));
    if (target) {
      target.scrollIntoView({ block: "center" });
      flash([target]);
    } else {
      window.scrollTo(0, 0);
    }
    placeCamera();
  };
  if (!fromLand) return reveal();
  // Fly down: the landscape tilts flat and rushes towards the chosen district.
  const d = regions[n].districts[0];
  ground.style.transformOrigin = `${d.offsetLeft + d.offsetWidth / 2}px ${d.offsetTop + d.offsetHeight / 2}px`;
  land.classList.add("dive");
  setTimeout(reveal, 620);
}

function closeRegion() {
  if (reader.dataset.mode === "land") return;
  setGlide(false);
  reader.dataset.mode = "land";
  current = -1;
  window.scrollTo(0, 0);
  // Pull back: the landscape rises out of the place we were reading.
  requestAnimationFrame(() => requestAnimationFrame(() => $("land").classList.remove("dive")));
}

$("back").addEventListener("click", closeRegion);
$("prev").addEventListener("click", () => openRegion(current - 1));
$("next").addEventListener("click", () => (current === regions.length - 1 ? closeRegion() : openRegion(current + 1)));
addEventListener("keydown", (e) => {
  if (reader.hidden || reader.dataset.mode !== "read" || e.target.matches("input, textarea")) return;
  if (e.key === "Escape") closeRegion();
  if (e.key === "ArrowRight") openRegion(current + 1);
  if (e.key === "ArrowLeft") openRegion(current - 1);
});

// Up close the page is a relief: it lies tilted in space and the text that
// matters stands up out of it, word by word. Red rises highest, yellow less,
// blue is pressed into the surface. The tilt slider lays the page flat again.
const tilt = $("tilt");
const setTilt = () => stage.style.setProperty("--tilt", `${tilt.value}deg`);
tilt.addEventListener("input", () => { stage.classList.add("dragging"); setTilt(); });
tilt.addEventListener("change", () => stage.classList.remove("dragging"));
if (innerWidth <= 900) tilt.value = 28;
setTilt();

// The page can be grabbed. A finger (or the mouse) dragged sideways turns it
// on the table, so the raised text can be seen from the side; dragging up and
// down with the mouse tilts it. A finger moving up and down scrolls as usual.
// Double tap puts the page straight again.
const grab = { id: null, x: 0, y: 0, turn: 0, tilt: 0, moved: false };
let turn = 0;
const setTurn = (deg) => { turn = Math.max(-24, Math.min(24, deg)); stage.style.setProperty("--turn", `${turn}deg`); };
stage.addEventListener("pointerdown", (e) => {
  if (e.button || e.target.closest("button, a, input")) return;
  Object.assign(grab, { id: e.pointerId, x: e.clientX, y: e.clientY, turn, tilt: +tilt.value, moved: false });
});
addEventListener("pointermove", (e) => {
  if (e.pointerId !== grab.id) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  if (!grab.moved && Math.hypot(dx, dy) < 6) return;
  if (!grab.moved) { grab.moved = true; stage.classList.add("dragging"); setGlide(false); }
  setTurn(grab.turn + dx * 0.09);
  if (e.pointerType === "mouse") { tilt.value = grab.tilt - dy * 0.14; setTilt(); }
});
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => {
  if (e.pointerId !== grab.id) return;
  grab.id = null;
  stage.classList.remove("dragging");
});
stage.addEventListener("dblclick", () => setTurn(0));

// Reading time for the ticks: a passage counts as "in front of the reader"
// while it sits in the middle band of the screen in an open section.
let ticks = [];
setInterval(() => {
  if (document.hidden || reader.hidden || reader.dataset.mode !== "read") return;
  for (const t of ticks) {
    if (t.btn.classList.contains("ripe") || !t.first.offsetParent) continue;
    const r = t.first.getBoundingClientRect();
    const y = (r.top + r.bottom) / 2;
    if (y < innerHeight * 0.15 || y > innerHeight * 0.8) continue;
    t.seen += 0.25;
    if (t.seen >= t.need) t.btn.classList.add("ripe");
  }
}, 250);

// Each section gets its own photograph far behind the page.
const scenes = [...document.querySelectorAll(".scene img")];
let scene = 0;
function setScene(n) {
  scene = ((n % scenes.length) + scenes.length) % scenes.length;
  scenes.forEach((img, i) => img.classList.toggle("on", i === scene));
}
// The photograph also changes by itself once a minute, with a slow cross-fade.
setInterval(() => { if (!document.hidden && !reader.hidden) setScene(scene + 1); }, 60000);

function placeCamera() {
  if (reader.hidden || current < 0) return;
  // The page is tilted around the line across the middle of the screen, so
  // scrolling feels like moving over a surface instead of up a wall.
  const article = stage.parentElement;
  const y = innerHeight / 2 - article.getBoundingClientRect().top;
  article.style.perspectiveOrigin = `50% ${y}px`;
  stage.style.transformOrigin = `50% ${y - stage.offsetTop}px`;
  const mid = innerHeight / 2;
  let at = null, best = Infinity;
  for (const p of regions[current].paras) {
    const r = p.getBoundingClientRect();
    if (r.bottom < 0) continue;
    if (r.top > innerHeight) break;
    const d = r.top > mid ? r.top - mid : r.bottom < mid ? mid - r.bottom : 0;
    if (d < best) { best = d; at = p; }
  }
  if (at && !at.classList.contains("focus")) {
    stage.querySelector("p.focus")?.classList.remove("focus");
    for (const t of document.querySelectorAll(".tower.here")) t.classList.remove("here");
    at.classList.add("focus");
    for (const t of at.towers) t.classList.add("here");
  }
}
addEventListener("scroll", placeCamera, { passive: true });

// Glide: the page scrolls by itself, and the speed follows the relief. It
// hurries over ordinary and background text, slows down on main points and
// crawls past red ones. In bulletproof mode it stops at each unsigned red passage.
const PACE = { none: 46, background: 84, main: 19, critical: 12 }; // pixels per second
const glide = { on: false, speed: 0, y: 0, last: 0, stopped: new Set() };
function setGlide(on) {
  if (on === glide.on) return;
  glide.on = on;
  $("glide").setAttribute("aria-pressed", on);
  $("glide").querySelector("span").textContent = on ? "Pause" : "Glide";
  if (!on) return void (stage.dataset.pace = "");
  glide.y = scrollY; glide.speed = 0; glide.last = performance.now();
  requestAnimationFrame(glideStep);
}
function glideStep(now) {
  if (!glide.on) return;
  const dt = Math.min(0.1, (now - glide.last) / 1000);
  glide.last = now;
  const p = stage.querySelector("p.focus");
  const zone = p?.zone || "none";
  if (p && !$("bp").hidden && !glide.stopped.has(p) && p.querySelector(".w.critical:not(.signed)")) {
    glide.stopped.add(p); // stop once here; pressing Glide again moves on
    return setGlide(false);
  }
  stage.dataset.pace = zone;
  glide.speed += (PACE[zone] - glide.speed) * Math.min(1, dt * 2.5); // ease between speeds
  glide.y += glide.speed * dt;
  const end = $("next").getBoundingClientRect().top < innerHeight * 0.6 || glide.y >= document.documentElement.scrollHeight - innerHeight;
  window.scrollTo(0, glide.y);
  if (end) return setGlide(false);
  requestAnimationFrame(glideStep);
}
$("glide").addEventListener("click", () => setGlide(!glide.on));
for (const type of ["wheel", "touchmove"]) addEventListener(type, () => setGlide(false), { passive: true });
addEventListener("keydown", (e) => {
  if (reader.hidden || reader.dataset.mode !== "read" || e.target.matches("input, textarea, button")) return;
  if (e.key === " ") { e.preventDefault(); setGlide(!glide.on); }
  else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key)) setGlide(false);
});

function flash(els) {
  els[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
  for (const m of els) {
    m.classList.add("flash");
    setTimeout(() => m.classList.remove("flash"), 1800);
  }
}

// Go to a sentence wherever it is: open its section first if needed.
function goTo(els) {
  if (!els.length) return;
  const n = regions.findIndex((r) => r.el.contains(els[0]));
  if (n !== current) {
    openRegion(n, els[0]);
    setTimeout(() => flash(els), reader.dataset.mode === "land" ? 700 : 50);
  } else {
    flash(els);
  }
}

// ---- Render a pre-read ------------------------------------------------------
function render({ title, summary, paragraphs, sections, highlights, questions = [] }, bulletproof) {
  $("title").textContent = title;
  $("summary").textContent = summary;
  reader.dataset.mode = "land";
  $("land").classList.remove("dive");
  current = -1;

  const bySentence = new Map();
  highlights.forEach((h, i) => {
    for (let s = h.from; s <= h.to; s++) bySentence.set(s, i);
  });

  const marks = new Map(); // highlight index -> its word blocks
  const sentenceEls = new Map(); // sentence id -> its elements, for "show me in the text"
  const paraEls = paragraphs.map((para) => {
    const p = el("p");
    // The paragraph takes the level of its most important highlight.
    p.zone = para.sentences
      .map((s) => highlights[bySentence.get(s.id)]?.level)
      .filter(Boolean)
      .sort((a, b) => RANK[b] - RANK[a])[0] || "none";
    if (p.zone !== "none") p.className = `zone zone-${p.zone}`;
    p.towers = [];
    p.words = 0;
    for (const s of para.sentences) {
      const i = bySentence.get(s.id);
      p.words += s.text.split(/\s+/).length;
      if (i === undefined) {
        const span = el("span", "", s.text + " ");
        p.append(span);
        sentenceEls.set(s.id, [span]);
        continue;
      }
      // A highlighted sentence is built word by word: each word is a small block
      // that rises out of the page (or sinks into it), ramping up at both ends.
      const h = highlights[i];
      const words = s.text.split(" ");
      const blocks = words.map((w, k) => {
        const b = el("b", `w ${h.level}`, w + " ");
        if (k === 0) b.classList.add("first");
        if (k === words.length - 1) b.classList.add("last");
        if (h.note) b.title = h.note;
        return b;
      });
      p.append(...blocks);
      sentenceEls.set(s.id, blocks);
      if (!marks.has(i)) marks.set(i, []);
      marks.get(i).push(...blocks);
    }
    return p;
  });

  regions = (sections?.length ? sections : [{ title: "Document", start: 0, end: paraEls.length - 1 }]).map((sec) => {
    const paras = paraEls.slice(sec.start, sec.end + 1);
    const section = el("section", "region");
    section.hidden = true;
    section.append(...paras);
    return { title: sec.title, el: section, paras, districts: [], minis: [], words: paras.reduce((n, p) => n + p.words, 0) };
  });
  stage.replaceChildren(...regions.map((r) => r.el));
  buildLand($("land"), false);
  buildLand($("map"), true);

  // Bulletproof state: which red passages are signed, which questions are answered.
  const critical = highlights.map((h, i) => [h, i]).filter(([h]) => h.level === "critical");
  const signed = new Set();
  const answered = new Set();
  const signer = $("signer");
  signer.value = "";
  $("bp").hidden = !bulletproof;
  setSide(false); // signing happens on the page; the panel is there if wanted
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
    const done = allSigned && answered.size === questions.length;
    $("done").hidden = !done;
    if (done) {
      $("done").textContent =
        `Bulletproof ✓  ${signer.value.trim() || "You"} signed ${critical.length} red ` +
        `passage${critical.length === 1 ? "" : "s"} and answered ${questions.length} ` +
        `question${questions.length === 1 ? "" : "s"} correctly on ${new Date().toLocaleString()}.`;
    }
  };
  signer.oninput = update;

  // Signing a red passage: from its tick on the page, or from the panel.
  const panelRows = new Map();
  const signPassage = (i) => {
    if (signed.has(i)) return;
    signed.add(i);
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const who = signer.value.trim();
    const row = panelRows.get(i);
    if (row) {
      row.sign.replaceWith(el("span", "signed", `✓ Signed${who ? ` by ${who}` : ""} at ${time}`));
      row.li.classList.add("is-signed");
    }
    const tick = ticks.find((t) => t.i === i);
    if (tick) {
      tick.btn.classList.add("ripe", "done");
      tick.btn.title = `Signed at ${time}`;
    }
    for (const m of marks.get(i) || []) {
      m.classList.add("signed");
      const p = m.parentElement;
      const all = !p.querySelector(".w.critical:not(.signed)");
      p.classList.toggle("all-signed", all);
      for (const t of p.towers) t.classList.toggle("signed", all);
    }
    update();
  };

  // Each red passage carries a porcelain tick that only appears once the
  // passage has been in front of the reader long enough to have been read.
  ticks = [];
  if (bulletproof) {
    for (const [, i] of critical) {
      const blocks = marks.get(i) || [];
      if (!blocks.length) continue;
      const btn = el("button", "tick");
      btn.type = "button";
      btn.title = "I have read this: sign it";
      btn.setAttribute("aria-label", "Sign this passage as read");
      btn.addEventListener("click", () => signPassage(i));
      blocks.at(-1).after(btn);
      // About a quarter of a second per word, between 2.5 and 8 seconds.
      ticks.push({ i, btn, first: blocks[0], need: Math.max(2.5, Math.min(8, blocks.length * 0.28)), seen: 0 });
    }
  }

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
      li.addEventListener("click", () => goTo(marks.get(i) || []));
      if (bulletproof && level === "critical") {
        const sign = el("button", "sign", "Sign");
        sign.type = "button";
        sign.addEventListener("click", (e) => { e.stopPropagation(); signPassage(i); });
        li.append(sign);
        panelRows.set(i, { li, sign });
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
    where.addEventListener("click", () => goTo(sentenceEls.get(q.sentence) || []));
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
