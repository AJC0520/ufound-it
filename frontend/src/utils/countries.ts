// Intl.DisplayNames can name a region but not list them, and trying every
// two-letter code also yields non-countries (EU, UN, ZZ) and retired codes
// that share a name with a current one (DD and DE are both "Germany").
// So the codes are the ISO 3166-1 list, and only the names come from Intl.
const ISO_COUNTRY_CODES = `
  AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI
  BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN
  CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK
  FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM
  HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN
  KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK
  ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP
  NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW
  SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF
  TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI
  VN VU WF WS YE YT ZA ZM ZW
`
  .trim()
  .split(/\s+/)

export interface Country {
  /** Lowercase, as the dataset and the API store it, e.g. "no". */
  code: string
  /** English name, e.g. "Norway". */
  name: string
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

/** Every country, sorted by name, for the suggestions in the form. */
export const countries: Country[] = ISO_COUNTRY_CODES.map((code) => ({
  code: code.toLowerCase(),
  name: regionNames.of(code) ?? code,
})).sort((a, b) => a.name.localeCompare(b.name, 'en'))

// Ignores case, accents and surrounding spaces, so "curacao " still
// matches "Curaçao".
function normalizeName(name: string) {
  return name
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

const codesByName = new Map(
  countries.map(({ code, name }) => [normalizeName(name), code]),
)

/** The country code for a typed country name, or null if none matches. */
export function countryCodeFromName(name: string): string | null {
  return codesByName.get(normalizeName(name)) ?? null
}

const namesByCode = new Map(countries.map(({ code, name }) => [code, name]))

/** The name for a country code like "no", or null if it is not a country. */
export function countryNameFromCode(code: string): string | null {
  return namesByCode.get(code.toLowerCase()) ?? null
}
