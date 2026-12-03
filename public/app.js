const $ = (id) => document.getElementById(id);
const show = (which) => {
  for (const id of ["start", "busy", "reader"]) $(id).hidden = id !== which;
  $("new").hidden = which !== "reader";
};

fetch("/api/config").then((r) => r.json()).then((c) => { $("demo").hidden = !c.demo; });

// File picking and drag and drop
const drop = $("drop");
const setFile = () => {
  const f = $("file").files[0];
  $("droplabel").textContent = f ? f.name : "Choose a PDF or Word file";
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

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").hidden = true;
  const data = new FormData();
  if ($("file").files[0]) data.append("file", $("file").files[0]);
  data.append("url", $("url").value);
  data.append("text", $("text").value);
  data.append("purpose", $("purpose").value);

  show("busy");
  try {
    const res = await fetch("/api/preread", { method: "POST", body: data });
    const body = await res.json().catch(() => ({ error: "The server gave an unreadable answer." }));
    if (!res.ok) throw new Error(body.error);
    render(body);
    show("reader");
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

function render({ title, summary, paragraphs, highlights }) {
  $("title").textContent = title;
  $("summary").textContent = summary;

  const bySentence = new Map();
  highlights.forEach((h, i) => {
    for (let s = h.from; s <= h.to; s++) bySentence.set(s, i);
  });

  const doc = $("doc");
  doc.replaceChildren();
  const marks = new Map(); // highlight index -> its <mark> elements
  for (const para of paragraphs) {
    const p = document.createElement("p");
    // The paragraph becomes a zone in the colour of its most important highlight.
    const rank = { background: 1, main: 2, critical: 3 };
    const zone = para.sentences
      .map((s) => highlights[bySentence.get(s.id)]?.level)
      .filter(Boolean)
      .sort((a, b) => rank[b] - rank[a])[0];
    if (zone) p.className = `zone zone-${zone}`;
    for (const s of para.sentences) {
      const i = bySentence.get(s.id);
      if (i === undefined) {
        p.append(s.text + " ");
        continue;
      }
      const h = highlights[i];
      const mark = document.createElement("mark");
      mark.className = h.level;
      mark.textContent = s.text;
      if (h.note) mark.title = h.note;
      p.append(mark, " ");
      if (!marks.has(i)) marks.set(i, []);
      marks.get(i).push(mark);
    }
    doc.append(p);
  }

  const text = new Map(paragraphs.flatMap((p) => p.sentences.map((s) => [s.id, s.text])));
  for (const level of ["critical", "main", "background"]) {
    const items = highlights.map((h, i) => [h, i]).filter(([h]) => h.level === level);
    $(`n-${level}`).textContent = items.length;
    const list = $(`${level}-list`);
    if (!list) continue;
    list.replaceChildren();
    if (!items.length) {
      const li = document.createElement("li");
      li.className = "none";
      li.textContent = level === "critical" ? "Nothing flagged." : "None.";
      list.append(li);
    }
    for (const [h, i] of items) {
      const li = document.createElement("li");
      const quote = document.createElement("span");
      quote.className = "quote";
      quote.textContent = text.get(h.from);
      li.append(h.note || "(no note)", quote);
      li.addEventListener("click", () => {
        const els = marks.get(i) || [];
        els[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
        for (const el of els) {
          el.classList.add("flash");
          setTimeout(() => el.classList.remove("flash"), 1600);
        }
      });
      list.append(li);
    }
  }
}
