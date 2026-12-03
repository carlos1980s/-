# PreRead

An AI pre-read for long documents. Open a PDF, a Word file, a web page or pasted
text, and the app colours the parts that deserve attention:

- **Red**: check carefully (obligations, deadlines, money, risks, odd clauses, doubtful claims)
- **Yellow**: the main points
- **Blue**: background you can skim
- No colour: ordinary text

A side panel lists the red and yellow passages so you can jump to them.

## Run it

Needs Node.js 22 or newer and an Anthropic API key.

```bash
npm install
cp .env.example .env    # then put your key in .env
npm start               # open http://localhost:3000
```

To try the interface without a key, `npm run demo` uses simple keyword rules
in place of the AI.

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

## Limits

- Scanned PDFs (images of pages) have no text to extract; there is no OCR yet.
- Tables, columns and footnotes in PDFs come out as plain paragraphs.
- Nothing is stored: documents are held in memory for the request only, and
  the text is sent to Anthropic's API for the analysis.
