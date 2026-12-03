# PreRead

An AI pre-read for long documents. Open a PDF, a Word file, a web page or pasted
text, and the app colours the parts that deserve attention:

- **Red**: check carefully (obligations, deadlines, money, risks, odd clauses, doubtful claims)
- **Yellow**: the main points
- **Blue**: background you can skim
- No colour: ordinary text

The reader treats the document as a place, not a page. You first see the whole
document from above as a 3D landscape: each section is a district and each
paragraph a block whose height is its importance, so you can see where the red
is before reading a word. Click a district to fly down into it and read that
section; a small copy of the landscape stays in the corner to show where you
are and to fly back out. Up close the page is a relief: it lies tilted in space
and the text that matters stands up out of it, word by word. Red sentences
rise highest, yellow ones less, and blue ones are pressed into the surface. A
slider lays the page flat again, where it reads as ordinary highlighted text.
The page can be grabbed: drag it sideways with a finger or the mouse to turn it
and see the raised text from the side (double tap to straighten it). **Glide**
scrolls for you at a speed that follows the relief: quick over ordinary text,
slow on main points, slowest on red, and in bulletproof mode it stops at each
unsigned red passage. Space starts and pauses it. Far behind the reader are quiet, mostly white
photographs (misty mountains, trees in fog, a still lake; AI-generated, in
`public/img`) that change with each section and once a minute; the page
is a slab of clear glass, and the right-hand panel (filters, lists, signing) can
be hidden or shown with the button in the top bar.
A side panel lists the red and yellow passages so you can jump to them.

## Bulletproof mode

Tick **Bulletproof mode** before the pre-read when you must be sure you have
understood a document. Once a red passage has been in front of you long enough
to read, a porcelain tick appears beside it; tap it to sign (your name is
optional). You sign each red passage one by one,
and then answer a few multiple-choice questions the AI writes about the
document. A wrong answer can be retried after rereading the passage. The page
confirms when everything is signed and answered. Nothing is saved: the record
lasts only while the page is open.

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
   request. Claude answers with a short summary, the document's sections and a list of sentence ranges,
   each with a level (`background`, `main`, `critical`) and a note saying why.
   The answer is forced into a fixed JSON shape, and the server clamps the
   numbers and removes overlaps before using them.
3. **Show** (`public/`): the browser prints the original text and colours the
   sentences in those ranges. Each paragraph that holds a highlight also gets
   a faint tint in the colour of its most important one.

Claude only returns sentence numbers, never text, so the words on screen are
always the document's own.

## Limits

- Scanned PDFs (images of pages) have no text to extract; there is no OCR yet.
- Tables, columns and footnotes in PDFs come out as plain paragraphs.
- Nothing is stored: documents are held in memory for the request only, and
  the text is sent to Anthropic's API for the analysis.
