import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'

// Turns a search into SQL that matches each word on its own, and suggests a
// spelling when a search finds nothing. The places and shapes the words are
// matched against are kept in memory, see loadPlaces.

// MySQL's default InnoDB stopwords. They and words under 3 letters are not
// in the FULLTEXT index, so requiring one would make the search find nothing.
const STOPWORDS = new Set(
  'a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www'.split(
    ' ',
  ),
)

// The dataset stores countries as lowercase ISO codes, so "norway" has to
// become "no". Codes that are not countries (EU, UN) are harmless here,
// since no location uses them.
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const COUNTRY_NAMES = [...LETTERS].flatMap((first) =>
  [...LETTERS].flatMap((second) => {
    const code = first + second
    const name = regionNames.of(code)
    return name && name !== code
      ? [{ code: code.toLowerCase(), words: name.toLowerCase().split(/\s+/) }]
      : []
  }),
)

// Codes and everyday names for the countries with the most sightings, since
// the names above miss them: no word in "united states" starts with "usa",
// and "uk" starts "ukraine". Only these codes are listed, not every code,
// because most two-letter words are also U.S. states or Canadian provinces
// ("ca", "de", "in", "nl"), and the state match covers those.
const COUNTRY_ALIASES = new Map(
  Object.entries({
    us: ['us', 'usa', 'america'],
    gb: ['uk', 'gb', 'britain', 'england', 'scotland', 'wales'],
    au: ['au'],
    mx: ['mx'],
    nz: ['nz'],
    nl: ['holland'],
    de: ['deutschland'],
  }).flatMap(([code, aliases]) => aliases.map((alias) => [alias, code])),
)

/**
 * The country `word` is a listed name or code for, or else the countries
 * with a word in their name that starts with `word`.
 */
function countryCodes(word: string) {
  const alias = COUNTRY_ALIASES.get(word)
  if (alias) return [alias]
  return COUNTRY_NAMES.filter(({ words }) =>
    words.some((name) => name.startsWith(word)),
  ).map(({ code }) => code)
}

// Only letters and digits are kept, so characters like - * " % are neither
// boolean mode operators nor LIKE wildcards. Filler words are dropped,
// unless the search is nothing else.
function searchWords(search: string) {
  const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const meaningful = words.filter((word) => !STOPWORDS.has(word))
  return meaningful.length ? meaningful : words
}

type Place = {
  id: number
  cityWords: string[]
  state: string | null
  country: string | null
}
type Places = {
  places: Place[]
  shapes: { id: number; name: string }[]
  /** Every word in a city, shape or country name, and how many places use it. */
  words: Map<string, number>
  /** The same without the shapes, for suggesting place names. */
  placeWords: Map<string, number>
}

let placesCache: Promise<Places> | null = null

/** Forgets the places, since a new or edited sighting can add one. */
export function clearPlaces() {
  placesCache = null
}

// Finding "york" in "new york" with '% york%' cannot use an index, so MySQL
// would read all 33,000 locations for each of the four queries a search
// runs. Matching words against the places here takes about a millisecond.
function loadPlaces() {
  placesCache ??= Promise.all([
    pool.query<RowDataPacket[]>(
      'SELECT LOCATION_ID AS id, CITY AS city, STATE AS state, COUNTRY AS country FROM LOCATIONS',
    ),
    pool.query<RowDataPacket[]>(
      'SELECT SHAPE_ID AS id, NAME AS name FROM SHAPES',
    ),
  ]).then(([[locations], [shapes]]) => {
    const places: Place[] = locations.map((row) => ({
      id: row.id,
      cityWords: String(row.city)
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
      state: row.state,
      country: row.country,
    }))
    const names = shapes.map((row) => ({ id: row.id, name: String(row.name) }))

    const placeWords = new Map<string, number>()
    for (const word of [
      ...places.flatMap(({ cityWords }) => cityWords),
      ...COUNTRY_NAMES.flatMap(({ words }) => words),
      // So "englnd" is corrected to "england".
      ...COUNTRY_ALIASES.keys(),
    ]) {
      placeWords.set(word, (placeWords.get(word) ?? 0) + 1)
    }
    const words = new Map(placeWords)
    for (const { name } of names) words.set(name, (words.get(name) ?? 0) + 1)
    return { places, shapes: names, words, placeWords }
  })
  // Try again on the next search instead of keeping the failure.
  placesCache.catch(() => (placesCache = null))
  return placesCache
}

type Sql = { sql: string; params: (string | number)[] }

const inList = (column: string, values: (string | number)[]): Sql => ({
  sql: `${column} IN (${values.map(() => '?').join(', ')})`,
  params: values,
})

const joinSql = (parts: Sql[], separator: string): Sql => ({
  sql: parts.map(({ sql }) => sql).join(separator),
  params: parts.flatMap(({ params }) => params),
})

function anyOf(parts: Sql[]): Sql {
  if (!parts.length) return { sql: 'FALSE', params: [] }
  const { sql, params } = joinSql(parts, ' OR ')
  return { sql: `(${sql})`, params }
}

// Above this many places, such as "us" or "ca", MySQL looks them up itself
// through the STATE and COUNTRY indexes, so the query stays small.
const MAX_PLACE_IDS = 1000

/** How one search word can match: by place or shape, and by comments. */
function wordSql(word: string, { places, shapes }: Places) {
  const codes = countryCodes(word)
  const placeIds = places
    .filter(
      ({ cityWords, state, country }) =>
        cityWords.some((cityWord) => cityWord.startsWith(word)) ||
        state === word ||
        (country !== null && codes.includes(country)),
    )
    .map(({ id }) => id)
  const shapeIds = shapes
    .filter(({ name }) => name.startsWith(word))
    .map(({ id }) => id)

  const metadata: Sql[] = []
  if (placeIds.length > MAX_PLACE_IDS) {
    metadata.push({
      sql: `s.LOCATION_ID IN (SELECT LOCATION_ID FROM LOCATIONS
        WHERE CITY LIKE ? OR CITY LIKE ? OR STATE = ?
        ${codes.length ? `OR ${inList('COUNTRY', codes).sql}` : ''})`,
      params: [`${word}%`, `% ${word}%`, word, ...codes],
    })
  } else if (placeIds.length) {
    metadata.push(inList('s.LOCATION_ID', placeIds))
  }
  if (shapeIds.length) metadata.push(inList('s.SHAPE_ID', shapeIds))

  // Shorter words and stopwords are not in the FULLTEXT index.
  const inComments = word.length >= 3 && !STOPWORDS.has(word)
  return {
    word,
    metadata: metadata.length ? anyOf(metadata) : null,
    comments: inComments
      ? {
          sql: 'MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)',
          params: [`+${word}`],
        }
      : null,
  }
}

export type Search = { join: Sql; condition: Sql }

/**
 * Sightings where every search word is in the city, state, country, shape
 * or comments, written two ways.
 *
 * `condition` is checked row by row, which is fast when many match, since
 * reading in date order fills a page within a few rows.
 *
 * `join` is fast when few match. A sighting matches either with every word
 * in the comments, which one FULLTEXT lookup finds, or with some word in
 * its place or shape. So there is one lookup for the first case and one
 * per word for the second, each through an index. Looking words up one by
 * one in the comments instead made "bright light" three times slower.
 */
export async function searchSql(
  search: string | null | undefined,
): Promise<Search | null> {
  const words = searchWords(search ?? '')
  if (!words.length) return null

  const places = await loadPlaces()
  const matches = words.map((word) => wordSql(word, places))
  const anyField = matches.map(({ metadata, comments }) =>
    anyOf([metadata, comments].filter((part) => part !== null)),
  )
  // When a word matches no place or shape, its condition is MATCH alone,
  // and MySQL then fetches every match through the FULLTEXT index and sorts
  // them all, instead of reading in date order and stopping after a page.
  // At 10x that took "hovering" from 56 ms to 1.7 s. `+ 0 > 0` keeps the
  // same rows, since a match has a relevance above 0, but hides MATCH from
  // the index (#291).
  const rowByRow = matches.map(({ metadata, comments }) =>
    anyOf(
      [
        metadata,
        comments && {
          sql: `(${comments.sql}) + 0 > 0`,
          params: comments.params,
        },
      ].filter((part) => part !== null),
    ),
  )
  const condition = joinSql(rowByRow, ' AND ')

  // A word that can match nothing means no sighting has every word.
  // Otherwise every word has the comments or a place, so `parts` below is
  // never empty.
  if (matches.some(({ metadata, comments }) => !metadata && !comments)) {
    return {
      join: { sql: 'JOIN (SELECT NULL AS id) matches ON FALSE', params: [] },
      condition,
    }
  }

  const parts: Sql[] = []
  if (matches.every(({ comments }) => comments)) {
    parts.push({
      sql: 'SELECT UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS s WHERE MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)',
      params: [words.map((word) => `+${word}`).join(' ')],
    })
  }
  matches.forEach(({ metadata }, i) => {
    if (!metadata) return
    const others = anyField.filter((_, j) => j !== i)
    const where = joinSql([metadata, ...others], ' AND ')
    parts.push({
      sql: `SELECT s.UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS s WHERE ${where.sql}`,
      params: where.params,
    })
  })
  const ids = joinSql(parts, ' UNION ')

  return {
    join: {
      sql: `JOIN (${ids.sql}) matches ON matches.id = s.UFO_SIGHTING_ID`,
      params: ids.params,
    },
    condition,
  }
}

/**
 * How many letters must be added, removed, changed or swapped with the next
 * one to turn `a` into `b`, or Infinity if more than `max`. Swapped letters
 * count once, since "lihgt" is as common a typo as "ligt".
 */
function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return Infinity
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
    // The distance never shrinks in later rows, so stop early. Two rows
    // are checked, since a swap looks back two.
    if (Math.min(...current, ...previous) > max) return Infinity
    beforePrevious = previous
    previous = current
  }
  return previous[b.length] <= max ? previous[b.length] : Infinity
}

/**
 * The known word closest to `word`, allowing one typo in short words and
 * two in longer ones, or `word` itself if it is known or nothing is close.
 */
function closestWord(word: string, words: Map<string, number>) {
  // Short words have too many neighbours to guess from.
  if (word.length < 4 || words.has(word)) return word
  const max = word.length < 6 ? 1 : 2
  let best = { word, distance: Infinity, places: 0 }
  for (const [candidate, places] of words) {
    const distance = editDistance(word, candidate, max)
    if (distance > max) continue
    // The closest word, and of those the one most places share.
    if (
      distance < best.distance ||
      (distance === best.distance && places > best.places)
    ) {
      best = { word: candidate, distance, places }
    }
  }
  return best.word
}

/**
 * The search with misspelled place, shape and country names corrected,
 * such as "trondheim" for "tronheim", or null if no word changed.
 */
export async function correctSpelling(search: string | null | undefined) {
  const { words } = await loadPlaces()
  const original = searchWords(search ?? '')
  const corrected = original.map((word) => closestWord(word, words))
  return corrected.some((word, i) => word !== original[i])
    ? corrected.join(' ')
    : null
}

// Longer text is not a place name, and comparing it would only cost time.
const MAX_PLACE_SEARCH_LENGTH = 100

/**
 * A place search with misspelled city and country names corrected, such as
 * "Trondheim, Norway" for "Trondhiem, Norway", or null if no word changed.
 * Unlike correctSpelling it keeps the rest of the text as typed, since it
 * is searched for again as a place, and never suggests a shape.
 */
export async function correctPlaceSpelling(search: string) {
  if (search.length > MAX_PLACE_SEARCH_LENGTH) return null
  const { placeWords } = await loadPlaces()
  let changed = false
  const corrected = search.replace(/[\p{L}\p{N}]+/gu, (typed) => {
    const word = closestWord(typed.toLowerCase(), placeWords)
    if (word === typed.toLowerCase()) return typed
    changed = true
    // "Trondhiem" becomes "Trondheim", not "trondheim".
    const capital = typed[0] !== typed[0].toLowerCase()
    return capital ? word[0].toUpperCase() + word.slice(1) : word
  })
  return changed ? corrected.trim() : null
}
