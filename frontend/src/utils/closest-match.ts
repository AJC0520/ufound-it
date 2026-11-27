/**
 * How many letters must be added, removed, changed or swapped with the next
 * one to turn `a` into `b`. Swapped letters count once, since "nroway" is
 * as common a typo as "norwy". The same rule as the backend's search.
 */
export function editDistance(a: string, b: string) {
  let beforePrevious: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1)
      }
    }
    beforePrevious = previous
    previous = current
  }
  return previous[b.length]
}

/**
 * How close `typed` is to the start of any word in `name`, so a name that
 * is only partly typed, like "untied" for "United States", still counts,
 * the way the list itself finds "unit" in it. The typed text may be up to
 * `max` letters longer or shorter than the part it is compared with.
 */
function distanceToName(typed: string, name: string, max: number) {
  let best = Infinity
  for (const word of name.matchAll(/[\p{L}\p{N}]+/gu)) {
    const rest = name.slice(word.index)
    for (
      let length = typed.length - max;
      length <= typed.length + max;
      length++
    ) {
      if (length > 0 && length <= rest.length) {
        best = Math.min(best, editDistance(typed, rest.slice(0, length)))
      }
    }
  }
  return best
}

/**
 * The name closest to `text`, ignoring case, allowing one typo in short
 * text and two in longer, or null if none is that close. Of equally close
 * names, the first one wins, so the caller decides the order.
 */
export function closestMatch(text: string, names: string[]) {
  const typed = text.trim().toLocaleLowerCase()
  // Short text has too many neighbours to guess from.
  if (typed.length < 4) return null
  const max = typed.length < 6 ? 1 : 2
  let best: { name: string; distance: number } | null = null
  for (const name of names) {
    const distance = distanceToName(typed, name.toLocaleLowerCase(), max)
    if (distance <= max && (!best || distance < best.distance)) {
      best = { name, distance }
    }
  }
  return best?.name ?? null
}
