/**
 * Words that are never marked as misspelled: acronyms, words with digits and parts of web
 * addresses.
 */
export function shouldCheck(word: string): boolean {
  if (word.length < 2 || word.length > 40) return false
  if (/\d/.test(word)) return false
  if (/^[A-Z]{2,6}s?$/.test(word)) return false
  return true
}

export function normalizeApostrophe(word: string): string {
  return word.replace(/’/g, "'")
}

/** Common typing slips corrected instantly when autocorrect is on. */
export const commonTypos: Record<string, string> = {
  teh: 'the',
  adn: 'and',
  taht: 'that',
  thier: 'their',
  recieve: 'receive',
  recieved: 'received',
  wiht: 'with',
  becuase: 'because',
  definately: 'definitely',
  seperate: 'separate',
  occured: 'occurred',
  untill: 'until',
  wierd: 'weird',
  alot: 'a lot',
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
  im: "I'm",
  ive: "I've",
  i: 'I',
}

/** Gives a correction the same capital letters as the original word. */
export function matchCase(original: string, replacement: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return replacement.toUpperCase()
  if (original[0] && original[0] === original[0].toUpperCase()) {
    return replacement[0]!.toUpperCase() + replacement.slice(1)
  }
  return replacement
}

/**
 * Counts the typing slips between two words and stops early above `max`
 * (Damerau–Levenshtein distance).
 */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[][] = Array.from({ length: rows }, (_, i) => {
    const row = new Array<number>(cols).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j < cols; j++) d[0]![j] = j
  for (let i = 1; i < rows; i++) {
    let rowMin = Infinity
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, d[i - 2]![j - 2]! + 1)
      }
      d[i]![j] = value
      if (value < rowMin) rowMin = value
    }
    if (rowMin > max) return max + 1
  }
  return d[a.length]![b.length]!
}

/**
 * Finds the first word that starts with `prefix`, or would come after it, in a sorted
 * list.
 */
export function lowerBound(sorted: readonly string[], prefix: string): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (sorted[mid]! < prefix) low = mid + 1
    else high = mid
  }
  return low
}

/** Puts words already used in the document first, then shorter dictionary words. */
export function rankCompletions(
  prefix: string,
  dictionary: readonly string[],
  vocabulary: readonly [string, number][],
  limit = 5,
): string[] {
  const lower = prefix.toLowerCase()
  if (lower.length < 2) return []
  const seen = new Set<string>([lower])
  const out: string[] = []
  const fromDoc = vocabulary
    .filter(([word]) => word.length > lower.length && word.toLowerCase().startsWith(lower))
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
  for (const [word] of fromDoc) {
    const key = word.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(word)
    if (out.length >= limit) return out
  }
  const dictMatches: string[] = []
  for (let i = lowerBound(dictionary, lower); i < dictionary.length; i++) {
    const word = dictionary[i]!
    if (!word.startsWith(lower)) break
    if (!seen.has(word) && word.length > lower.length + 1) dictMatches.push(word)
    if (dictMatches.length > 400) break
  }
  dictMatches.sort((a, b) => a.length - b.length || a.localeCompare(b))
  for (const word of dictMatches) {
    out.push(word)
    if (out.length >= limit) break
  }
  return out
}
