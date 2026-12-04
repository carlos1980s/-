# Glasspaper

An AI pre-read for long documents. Open a PDF, a Word file, a web page or pasted
text, and the app colours the parts that deserve attention:

- **Red**: check carefully (obligations, deadlines, money, risks, odd clauses, doubtful claims)
- **Yellow**: the main points
- **Blue**: background you can skim
- No colour: ordinary text

The welcome page shows an example (a tenancy agreement, already pre-read) and,
beside it, **New document** and a **Bulletproof mode** label. The "i" next to
it explains bulletproof mode with a short animation.

The reader is one continuous page, with no sections and no side panel. The page
is a slab of clear glass lying tilted in space, and the text that matters stands
up out of it, word by word: red rises highest, yellow less, and blue is pressed
into the surface. Tap a highlighted sentence to see the AI's note about it. Far behind are quiet, AI-generated photographs (`public/img`)
that change once a minute.

There are three buttons at the bottom:

- Opening a document starts with a two-second flight over the glass sheet, from far off down
  onto the first lines. The sheet is narrow, so the photograph shows on both sides.
- **Glide / Stop** scrolls for you at a speed that follows the relief: quick
  over ordinary text, slow on main points, slowest on red. Space also toggles it.
- **Sign off** (shown once you reach the end of the
  document) opens the questions and the sign-off.
- **Exit** goes back to the welcome page.

## Bulletproof mode

Bulletproof mode is always on: it makes sure you have understood a document.
Every document has at least one red passage to confirm.
Beside each tick is a cross for "I don't understand": it opens an explanation of the
passage in plain words, written by the AI on request, and the passage can be confirmed from there.
Explanations use Claude Sonnet (`EXPLAIN_MODEL` changes that).
If the explanation does not help, the reader can ask for it another way (up to three), or set the
passage aside as not understood and carry on; set-aside passages turn lilac and are noted on the sign-off. About 7 seconds after a red passage comes into
view, a porcelain tick appears beside it; tap it and the passage turns green.
The page cannot be scrolled past a red passage until you tick it: trying to
shows the tick at once and a warning. Glide stops there too. **Sign off** then asks a few
multiple-choice questions the AI writes about the document; a wrong answer can
be retried after rereading the passage. When all are answered correctly you can
sign off (your name is optional) and the page shows a record of who read it,
how many red passages were ticked and when. Nothing is saved: the record lasts
only while the page is open.

## Run it

Needs Node.js 22 or newer and an Anthropic API key.

```bash
npm install
cp .env.example .env    # then put your key in .env
npm start               # open http://localhost:3000
```

To try the interface without a key, `npm run demo` uses simple keyword rules
in place of the AI.

## Deploy on Render

The repository has a `render.yaml` blueprint. In Render choose
**New > Blueprint**, pick this repository, and fill in the two values it asks for:

- `ANTHROPIC_API_KEY`: your Anthropic key.
- `APP_PASSWORD`: a password of your choice. Visitors must enter it (with any
  user name) before they can use the app, so strangers who find the address
  cannot spend your key. Leave it empty for no password.

## How it works

1. **Extract** (`lib/extract.js`): the server pulls the text out of the document
   (pdf.js for PDF, mammoth for Word, Readability for web pages) and splits it
   into paragraphs and numbered sentences.
2. **Pre-read** (`lib/analyze.js`): the numbered sentences go to Claude in one
   request. Claude answers with a short summary and a list of sentence ranges,
   each with a level (`background`, `main`, `critical`) and a note saying why.
   The answer is forced into a fixed JSON shape, and the server clamps the
   numbers and removes overlaps before using them.
3. **Show** (`public/`): the browser prints the original text and colours the
   sentences in those ranges. Each paragraph that holds a highlight also gets
   a faint tint in the colour of its most important one.

Claude only returns sentence numbers, never text, so the words on screen are
always the document's own.

## Testing the pre-read (`eval/`)

Checks how well a cheaper model does the pre-read, with a stronger model as judge.

```bash
node eval/gen.mjs --n 300                       # Opus writes 300 varied documents with hidden answers
node eval/run.mjs --prompt v0 --split train     # Haiku pre-reads them with the first prompt (eval/prompts/v0.txt)
node eval/judge.mjs --prompt v0 --split train   # hidden-answer scores + Opus grades each pre-read
```

Every fifth document is held out (`--split test`) so a prompt tuned on the rest
can be checked on documents it was not tuned on. A new prompt goes in
`eval/prompts/v1.txt` and is run with `--prompt v1`; `--prompt live` uses the
prompt now in `lib/analyze.js`. Results land in
`eval/data/` (not committed). The scripts need `ANTHROPIC_API_KEY`.
Another model is run with `--model claude-opus-5-5 --name opus-v0` and judged with
`--name opus-v0`. Results of the first test are in `eval/RESULTS.md`.

## Sharing

- **Certificate.** After signing off, the reader gets a link to a certificate page: who read which
  document, when, how many red passages were confirmed or set aside, the questions answered. The
  server signs the certificate, so the link cannot be altered; the document itself is not in it.
- **Send for review.** The **Send** button in the reader makes a link that carries the marked
  document inside the link. The person who opens it reads, confirms, answers and signs with their
  name, then sends their certificate back. They need no password, and can ask for explanations.
- Nothing is stored on the server for either. That keeps documents private, but it means a very
  long document does not fit in a link (the limit is about 60,000 characters of link), and the
  sender is not told automatically when the reader signs.

## Limits

- Scanned PDFs (images of pages) have no text to extract; there is no OCR yet.
- Tables, columns and footnotes in PDFs come out as plain paragraphs.
- Nothing is stored: documents are held in memory for the request only, and
  the text is sent to Anthropic's API for the analysis.
