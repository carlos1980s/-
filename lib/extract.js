// Turns a PDF, a Word file, a web page or pasted text into a list of paragraphs.
import dns from "node:dns/promises";
import net from "node:net";
import mammoth from "mammoth";
import { JSDOM, VirtualConsole } from "jsdom";
import { Readability } from "@mozilla/readability";

const clean = (s) => s.replace(/\s+/g, " ").trim();

export function paragraphsFromText(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map(clean)
    .filter(Boolean);
}

export async function paragraphsFromPdf(buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await task.promise;

  const paragraphs = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();

    // Group text fragments into lines by their vertical position.
    const lines = [];
    for (const item of items) {
      if (!item.str) continue;
      const y = item.transform[5];
      const size = item.height || Math.abs(item.transform[3]) || 10;
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - y) < size * 0.5) {
        last.text += item.str;
      } else {
        lines.push({ y, size, text: item.str });
      }
    }

    // Group lines into paragraphs: a larger-than-usual gap starts a new one.
    let current = "";
    let prev = null;
    const flush = () => {
      if (clean(current)) paragraphs.push(clean(current));
      current = "";
    };
    for (const line of lines) {
      if (!clean(line.text)) continue;
      if (prev) {
        const gap = prev.y - line.y;
        const newBlock =
          gap < 0 || gap > Math.max(prev.size, line.size) * 1.6 ||
          Math.abs(prev.size - line.size) > 1.5;
        if (newBlock) flush();
      }
      if (current.endsWith("-") && /^[a-zà-ÿ]/.test(line.text.trim())) {
        current = current.slice(0, -1) + line.text.trim(); // re-join hyphenated word
      } else {
        current += (current ? " " : "") + line.text;
      }
      prev = line;
    }
    flush();
  }
  await task.destroy();
  return paragraphs;
}

export async function paragraphsFromDocx(buffer) {
  const { value } = await mammoth.extractRawText({ buffer });
  return paragraphsFromText(value);
}

function isPrivateAddress(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return v === "::1" || v === "::" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

// Only public http(s) addresses: the server must not be usable to read internal ones.
async function assertPublicUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That does not look like a valid web address.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http and https addresses are supported.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host)
    ? [host]
    : (await dns.lookup(host, { all: true }).catch(() => {
        throw new Error(`Could not find the site ${host}.`);
      })).map((a) => a.address);
  if (addresses.some(isPrivateAddress)) {
    throw new Error("That address is not a public web page.");
  }
  return url;
}

export async function paragraphsFromUrl(raw) {
  let url = await assertPublicUrl(raw);
  let res;
  for (let hop = 0; ; hop++) {
    res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": "Mozilla/5.0 (compatible; Glasspaper/0.1)" },
      signal: AbortSignal.timeout(20000),
    });
    const next = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !next) break;
    if (hop >= 5) throw new Error("Too many redirects.");
    url = await assertPublicUrl(new URL(next, url).href);
  }
  if (!res.ok) throw new Error(`The page answered with error ${res.status}.`);

  const type = res.headers.get("content-type") || "";
  if (type.includes("application/pdf")) {
    return { title: url.hostname, paragraphs: await paragraphsFromPdf(Buffer.from(await res.arrayBuffer())) };
  }

  const html = await res.text();
  const dom = new JSDOM(html, { url: url.href, virtualConsole: new VirtualConsole() });
  const article = new Readability(dom.window.document).parse();
  if (!article?.content) throw new Error("Could not find the main text of that page.");

  const body = new JSDOM(article.content).window.document;
  const blocks = [...body.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td")]
    .filter((el) => !el.querySelector("p, li, blockquote"))
    .map((el) => clean(el.textContent))
    .filter(Boolean);
  const paragraphs = blocks.length ? blocks : paragraphsFromText(article.textContent || "");
  return { title: article.title || url.hostname, paragraphs };
}

// Paragraphs -> numbered sentences. The numbers are what the AI refers to.
export function segment(paragraphs) {
  const splitter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  let id = 0;
  return paragraphs.map((text) => ({
    sentences: [...splitter.segment(text)]
      .map((s) => s.segment.trim())
      .filter(Boolean)
      .map((t) => ({ id: id++, text: t })),
  })).filter((p) => p.sentences.length);
}
