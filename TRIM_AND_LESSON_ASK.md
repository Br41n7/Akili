# Fewer features, one place to ask (phase 4w)

## What was removed, and where its job went
| Removed | Now |
|---|---|
| **Get unstuck** tab | **Ask AI** has three answer modes: *Ask*, *Explain simply* (likely mix-up, analogy, one check question) and *Quick method* (fastest reliable method, when it works and when it does not). Same chat, same saved history. Old `?tab=help` links, saved study-plan tasks and recommendations that named "help" are sent to Ask AI. |
| Slides, mind map, knowledge graph, concept battle (inside **Study**) | Deleted: components, prompts, validators, AI task entries and tests. **Study** keeps the **study guide** and the **infographic**. |
Saved items already made (mind maps, decks, …) stay in the database but are no longer shown. Nothing needs migrating. The AI task registry no longer knows those tasks, so they cannot be called through `/api/ai/generate`.
Not removed (you did not name them): Snap & Solve, Topic analysis, Progress, Plan, Research, Flashcards. Research ("Editing and facts") overlaps most with Ask AI; say the word and it goes the same way.

## Ask a question after each lesson
Every lesson ends with a closed card, **Questions about this lesson**. Open it and ask. The tutor is given the lesson text first, then the matching parts of your other materials, and the same three modes are there. Questions are saved **per lesson** (migration 0018, column `lesson_id`), reload after a refresh, can be cleared, and never appear in the main Ask AI chat. Each question uses one request from the daily allowance, as Ask AI does.
**Run `0018_chat_history.sql` again** even if you already ran it: it is safe to repeat and adds the `lesson_id` column.

## Adding, removing or switching off a section without breaking the layout
One list, `lib/features.ts`, drives the phone bottom bar, the More sheet, the tablet row, the desktop sidebar, Home and the `?tab=` links.
- **Remove or switch off:** delete the line or set `on: false`. Every surface drops it. A Home heading with no tiles disappears. A lone last tile spans the row, so an odd count leaves no hole. The bottom bar sizes its columns to how many primary tabs exist.
- **Add:** add a line in `lib/features.ts`, add its entry in `LOOK` (label, icon, one line) in `app/projects/[id]/page.tsx` (TypeScript fails the build if you forget), draw it with `{tab === 'id' && …}`, and add `tab.<id>` / `tabdesc.<id>` to every language in `lib/i18n/messages.ts`. `tests/features.test.tsx` fails if any of those is missing, if there are not exactly four phone slots, or if Home would show an empty heading.
- Study kinds work the same way: `KINDS` in `components/StudyTools.tsx` and `ARTIFACT_KINDS`.

## Honest limits
- Tested by logic and component tests (jsdom). **Not looked at on a real phone or browser**, so spacing and the new answer-mode chips have not been seen by me.
- The answer modes are prompt instructions, not the old structured cards. Quality depends on the model; the "check question" is plain text with no marked answer.
- The new French, Spanish, Portuguese and Vietnamese strings were written by me and are not reviewed by native speakers.
- The lesson question box answers from the lesson and your materials but is not checked against them the way course citations are.

# When a lesson diagram fails (phase 4x)
`components/visual/LessonVisual.tsx`:
- **Creation failed:** the box now has *Try again*, *Report this problem* (one tap; sends the lesson title and the error text to the owner as a bug report, with a clear message if sending fails) and, when one of the learner's own uploaded files has a picture that fits the lesson, that picture with a **Download** button (`lib/download.ts`). If none matches it says so.
- **Edvance decided no diagram was needed:** shows *Draw one anyway* instead of nothing. The model may decline again; the learner is told and still gets the matching-picture download.
- **A diagram was drawn:** *Download this diagram* saves it as a PNG (drawn off-screen without buttons or quiz, via `html-to-image`, as the infographic does).
- Every source-picture card in lessons also has Download. If the browser blocks reading the picture, it opens in a new tab so it can be saved by hand.
Not tested in a real browser: the PNG capture (`html-to-image` does not run in jsdom) and the signed-link download. Tested: failure box, report (success and failure), retry, matching-picture list and download click, "Draw one anyway".
