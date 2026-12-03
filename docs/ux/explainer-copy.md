# Explainer copy

How to write the copy that explains a chart or metric (epic #138). Implementers write to it, and the clarity reviewer checks against it.

## Layers and budgets

| Layer | Where | Budget |
|-------|-------|--------|
| L1, subtitle | `Explainer.subtitle`, always visible under the heading | One sentence, ≤ 20 words |
| L2, insight | `ChartExplainer`'s `insight`, computed from the athlete's latest data | One sentence, ≤ 25 words |
| L3, "How to read this" | `whatItShows`, `howToRead`, `whatToDo`, `whatItNeeds`, closed by default | Each part ≤ 3 sentences, or ≤ 4 bullets of ≤ 15 words |
| L4, term | `TERMS` in `features/explainers/terms.ts`, shown by `Term` | One definition, ≤ 25 words |

## Components

- `ChartExplainer` renders a panel's heading, L1, L2 and the L3 toggle. Pass the panel's range or mode buttons as `actions` so they share the heading row.
- `Term` marks one term: `<Term id="ctl">Fitness (CTL)</Term>`. Without children it shows the term's label.
- `TermText` takes a plain string, such as a readout a pure formatter builds, and makes the first use of each known term label a `Term`. Use it when the copy is a string, and `Term` when you write JSX.
- Each feature keeps its `Explainer` in its own folder and adds one line to `features/explainers/registry.ts`.

## Style

- Write for a reader of about 12. Use second person ("your Fitness") and the present tense.
- Use the glossary's UI terms (such as "Fitness (CTL)"), never a term from its *Avoid* list. Copy may leave detail out but must never contradict `GLOSSARY.md` or the code.
- Spell out each abbreviation on its first use in L3, or mark it with a `Term`.
- Give every number its unit. Say "higher is faster" wherever an axis is inverted.
- A `—` or an empty state says why the value is missing and links to the fix (Settings, Import, Log Activity).
- Don't write "simply" or "just", don't use exclamation marks, and don't repeat the heading.
- Never give meaning by colour alone: name the colour's meaning in words too.

## Novice rubric

| # | Check | Pass when |
|---|-------|-----------|
| R1 | What does it show? | Answerable from L1 alone |
| R2 | Is my number good? | Answerable from L2, or from L3's "How to read it" |
| R3 | What do I do? | L3's "What to do with it" gives a concrete action |
| R4 | Missing data | Every `—` or empty state says why and links to the fix |
| R5 | Jargon | No abbreviation without a `Term` or an expansion on first use |
| R6 | Not verbose | Within the word budgets. L3 closed by default. With L3 closed, the chart takes the same vertical space as before the change, ± one subtitle line. |
| R7 | Accessible | Keyboard opens and closes L3 and Terms; there are aria-expanded and aria-describedby links; no colour-only meaning; both schemes are legible |
| R8 | Correct | The copy matches `GLOSSARY.md` and the code (thresholds, windows, constants) |
