// Where a keyword occurs in a hit row's text (session-view::REQ-002): found case-insensitively on the text's
// lowercase, as global search's `includes` finds it, and given as offsets of the text itself. The two differ when a
// letter lowers to a different number of UTF-16 units — İ (U+0130) lowers to i and U+0307 — so an offset of the
// lowercase would cut the text one unit late for every such letter before it.
//
// Each lowered unit is traced to the character it came from by that character's own lowercase. This matches the
// lowercase of the whole text unit for unit: the only mapping `toLowerCase` makes by context, the final sigma, gives
// one unit either way (an enumeration of every code point found İ the only one whose lowercase changes length, and
// the final sigma the only context-dependent one, under Node 24 and 26).

/** An occurrence as offsets of the text: it starts at `start` and ends before `end` */
export interface Occurrence {
  start: number
  end: number
}

/** The offset the character at `i` starts at: one earlier when `i` is the second half of a surrogate pair */
function charStart(text: string, i: number): number {
  return i > 0 && (text.codePointAt(i - 1) as number) > 0xffff ? i - 1 : i
}

function sameOffsets(text: string, lower: string, k: string): Occurrence[] {
  const found: Occurrence[] = []
  for (let u = lower.indexOf(k); u !== -1; ) {
    const last = charStart(text, u + k.length - 1)
    const end = last + ((text.codePointAt(last) as number) > 0xffff ? 2 : 1)
    found.push({ start: charStart(text, u), end })
    u = lower.indexOf(k, end)
  }
  return found
}

/**
 * Every occurrence of `needle` in `text`, case-insensitively, in order and not overlapping; none when the needle is
 * empty. An occurrence covers every character one of its lowered units came from, so it never cuts a character in
 * two, and the next one is looked for after that last character.
 */
export function occurrences(text: string, needle: string): Occurrence[] {
  if (needle === '') return []
  const lower = text.toLowerCase()
  const k = needle.toLowerCase()
  // No letter lowered to more units, so an offset of the lowercase is the text's own. Nearly every text is one of
  // these, and a question can be hundreds of kilobytes long: the tracing below would visit its every character
  if (lower.length === text.length) return sameOffsets(text, lower, k)
  // from[u]: the offset in text of the character lowered unit u came from; unit[i]: the first lowered unit of the
  // character at offset i, for every offset a character starts at and for text.length
  const from: number[] = []
  const unit: number[] = []
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i) as number)
    unit[i] = from.length
    for (let n = ch.toLowerCase().length; n > 0; n--) from.push(i)
    i += ch.length
  }
  unit[text.length] = lower.length
  const found: Occurrence[] = []
  for (let u = lower.indexOf(k); u !== -1; ) {
    const last = from[u + k.length - 1]
    const end = last + String.fromCodePoint(text.codePointAt(last) as number).length
    found.push({ start: from[u], end })
    u = lower.indexOf(k, unit[end])
  }
  return found
}
