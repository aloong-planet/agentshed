// Where a hit row starts when its keyword would be out of view (session-view::REQ-002). Characters are counted on
// the text the row is given, which is the question as shown (its line breaks and runs of spaces already one space
// whenever it is read), each as one — one outside the basic plane, such as an emoji, too — so a moved start never
// cuts one in two. Which text a row shows is decided by laying it out (SessionHits.tsx); this only says what the
// candidates are.
import { occurrences } from './occurrences'

/** Characters of context kept before the keyword when a row is moved (REQ-002/AC-02) */
const BEFORE = 20

/**
 * The most UTF-16 units of a question a row is given. A row is one line, and at about 3 px for the narrowest letters
 * this many overflow a 6,000 px wide one, so what is left out could not have been seen. A question can be hundreds of
 * kilobytes long (the summary after a context compaction), and laying a thousand of those out takes seconds.
 */
export const ROW_TEXT = 2000

/** `text` from `from`, as much as a row is given, ending in an ellipsis where it is cut */
function rowText(text: string, from: number): string {
  let end = from + ROW_TEXT
  if (end >= text.length) return text.slice(from)
  // Never between the halves of a surrogate pair
  if ((text.codePointAt(end - 1) as number) > 0xffff) end--
  return `${text.slice(from, end)}…`
}

/**
 * The candidate texts of a row, each no longer than a row is given. `full` is the question from its beginning, null
 * when the first occurrence of the keyword does not end within it. The other two are for a row whose first
 * occurrence would be out of view: `before` starts 20 characters before that occurrence, `at` starts at the
 * occurrence itself, each after an ellipsis. `before` is null when the occurrence lies within the first 20
 * characters (it would be the whole text); both are null when the keyword opens the text or is not in it. The
 * occurrence is the highlight's first (occurrences.ts).
 */
export function hitWindow(text: string, needle: string): { full: string | null; before: string | null; at: string | null } {
  const first = occurrences(text, needle)[0]
  if (first === undefined || first.start === 0) return { full: rowText(text, 0), before: null, at: null }
  let from = first.start
  for (let n = 0; n < BEFORE && from > 0; n++) from -= from > 1 && (text.codePointAt(from - 2) as number) > 0xffff ? 2 : 1
  return {
    full: first.end <= ROW_TEXT ? rowText(text, 0) : null,
    before: from > 0 ? `…${rowText(text, from)}` : null,
    at: `…${rowText(text, first.start)}`
  }
}
