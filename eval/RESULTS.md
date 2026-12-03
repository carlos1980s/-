# Can Haiku do the pre-read instead of Opus?

Tested on 3 December 2026.

> Update, same day: after reading these results the owner chose to switch the live site to Haiku with the new prompt (`v2`). The first live prompt is kept as `eval/prompts/v0.txt`. "Live prompt" below means that first prompt. The prompt on the site differs from the tested `v2` in one respect, added afterwards and not tested: every document gets at least one red passage. Later the same day the owner also widened what counts as red, to every obligation, claim and important fact (the prompt before that change is kept as `eval/prompts/v3-live-before-broad-red.txt`). On the 12 held-out documents that raised red from about 8 passages per document to about 13, covering about 40% of the text; it was checked against the hidden answers only (98.6% of traps red) and not graded by the judge. The owner then went back to red meaning danger only: the site again uses `eval/prompts/v3-live-before-broad-red.txt`, and the wider version is kept as `eval/prompts/v4-broad-red.txt`.

## The answer

**Not yet. Keep Opus on the live site.**

- With the current prompt, Haiku is clearly weaker than Opus: it misses about one in five passages a reader must check, where Opus misses about one in twelve.
- A rewritten prompt fixed most of the missing warnings, but Haiku then marks too much red. On the held-out documents its overall grade did not move (3.83 before and after), against 4.33 for Opus.
- Haiku was never graded better than Opus on any single document, with either prompt.
- Switching would save about 4 cents per document and would not make the pre-read faster.

## What was tested

- 60 documents written by Opus for the test: contracts, policies, reports, a scientific paper, news features, meeting minutes and others, in English, Spanish, French and German, from about 500 to 2,500 words. For each one Opus also recorded, hidden from the model under test, which sentences a careful reader must not miss ("traps") and which carry the document ("points").
- 48 documents were used to compare prompts ("training"). 12 were held out and only used for the final check ("held-out"). The held-out numbers are the ones to trust.
- Each pre-read was scored two ways: against the hidden answers, and by Opus acting as a judge who grades the pre-read from 1 to 5 without knowing which model or prompt made it.
- Three set-ups: Haiku with the live prompt, Haiku with the best rewritten prompt (`eval/prompts/v2.txt`), and Opus with the live prompt as the bar.

The plan was 300 documents; it was cut to 60 to fit a $20 budget.

## Scores

Held-out documents (12) — the headline:

| | Haiku, live prompt | Haiku, new prompt | Opus, live prompt |
|---|---|---|---|
| Judge: overall (1–5) | 3.83 | 3.83 | 4.33 |
| Judge: catches what must be checked | 3.67 | 4.00 | 4.25 |
| Judge: red marks are deserved | 4.83 | 3.92 | 4.75 |
| Judge: yellow (main points) | 3.67 | 3.67 | 3.92 |
| Judge: blue is safe to skim | 4.17 | 4.42 | 3.83 |
| Judge: notes on red passages | 4.17 | 4.00 | 4.92 |
| Judge: summary | 4.17 | 4.42 | 4.67 |
| Hidden traps marked red | 76.8% | 91.3% | 91.3% |
| Hidden main points marked | 58.0% | 78.3% | 88.4% |
| Red passages per document | 5.2 | 8.3 | 6.1 |
| Share of the text given a colour | 34.4% | 38.9% | 41.4% |

Training documents (48):

| | Haiku, live prompt | Haiku, new prompt | Opus, live prompt |
|---|---|---|---|
| Judge: overall (1–5) | 3.63 | 4.00 | 4.46 |
| Judge: catches what must be checked | 3.33 | 4.38 | 4.54 |
| Judge: red marks are deserved | 4.73 | 3.85 | 4.77 |
| Judge: yellow (main points) | 3.65 | 3.75 | 3.90 |
| Judge: blue is safe to skim | 4.13 | 4.60 | 4.46 |
| Judge: notes on red passages | 4.08 | 4.19 | 4.77 |
| Judge: summary | 3.92 | 4.33 | 4.88 |
| Hidden traps marked red | 82.9% | 97.7% | 92.3% |
| Hidden main points marked | 71.3% | 77.2% | 89.7% |
| Red passages per document | 6.0 | 9.6 | 6.5 |
| Share of the text given a colour | 39.0% | 48.1% | 46.4% |
| Documents graded below 3 | 2 | 0 | 0 |

Document by document, judge's overall grade:

| Comparison | Training (48) | Held-out (12) |
|---|---|---|
| Haiku new prompt vs Haiku live prompt | better on 19, same on 26, worse on 3 | better on 3, same on 6, worse on 3 |
| Haiku new prompt vs Opus | better on 0, same on 27, worse on 21 | better on 0, same on 6, worse on 6 |
| Haiku live prompt vs Opus | better on 1, same on 16, worse on 31 | better on 0, same on 6, worse on 6 |

The first rewrite (`v1.txt`, training only) scored 3.90 overall: it caught as much as v2 but marked 11.6 red passages per document, so v2 added a step that sorts real warnings from ordinary duties.

## Cost and speed

| | Haiku, live prompt | Haiku, new prompt | Opus, live prompt |
|---|---|---|---|
| Cost per document | $0.0015 | $0.002 | $0.044 |
| Seconds per document | 10.1 | 14.4 | 12.2 |

Times were measured with eight documents running at once, so a single document on the site may be somewhat faster for both models.

The whole test cost about $18: $7.65 for Opus to write the documents, $7.60 for Opus to grade, $2.70 for the Opus pre-reads and $0.30 for all the Haiku pre-reads.

## What Haiku gets wrong

With the live prompt:

- **It under-warns.** Of 109 sentences the judge said should have been red, 73 were left without any colour and 34 were only yellow. Typical cases: a penalty stated in a calm tone, a small condition that triggers a larger consequence elsewhere, a one-sided term.
- **It does not compare the document with itself.** Two clauses that disagree, a yearly figure that does not match the monthly one, a deadline that falls after the meeting it is for: these were routinely missed.
- **It accepts doubtful claims**, such as a medical risk stated far below the usual rate.
- **Blue sometimes covers a risky sentence**, telling the reader the area is safe to skim.
- It almost never cries wolf: 3 wrongly red sentences in 48 documents.

With the new prompt:

- The missing warnings are largely fixed, including contradictions and sums that do not add up, and blue is safer.
- **It now over-warns.** Routine terms get red next to the real traps: an ordinary probation period, a standard disclaimer, a hotel allowance. That is what cost it the gain on the held-out documents.
- Its notes are still less exact than Opus's, with occasional wrong details.

## Limits of this test

- The documents are AI-written and 500 to 2,500 words long. Real documents are messier and often much longer; neither model was tested on those.
- Opus wrote the documents, set the hidden answers and did the grading, so the test may favour Opus's own way of reading.
- 12 held-out documents is a small sample. A half-point gap between Haiku and Opus is a clear signal; smaller differences, such as the new prompt's zero gain on the held-out set against its gain on the training set, could go either way with more documents.
- The new prompt was tuned on the training documents, so its training scores flatter it.
- Each pre-read was run once; results vary a little from run to run.
- The new prompt was not tried with Opus.

## Recommendation

1. **Leave the live site on Opus with the current prompt.** Nothing on the live site was changed by this test.
2. Haiku is not a like-for-like replacement: the choice is between too few warnings (live prompt) and too many (new prompt), and both are weaker than Opus on what matters most in this product, a red mark the reader can trust.
3. The saving is small in absolute terms: about $4 per 100 documents.
4. If cost becomes a concern later, the next things worth testing are a middle model (Sonnet) and the new prompt's self-checking steps with Opus, on a larger set that includes real documents.
