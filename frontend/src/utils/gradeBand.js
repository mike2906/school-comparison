/**
 * Reading the grades a school's fee text names ("ПК", "VIII - XII клас", "1-7 клас",
 * "Grade 5") so the UI can show our own translated label instead of the website's
 * wording. Preschool (ПК / ПГ / PK, the year before 1st grade) is grade 0.
 */

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 }
const PRESCHOOL = 'пгу|пук|пк|пг|pk|подготвителна група|подготвителен клас|pre-?school'
const ITEM = `(${PRESCHOOL}|[ivx]{1,4}|\\d{1,2})\\.?`
const GRADE_WORD = '(?:клас(?:ове)?|кл\\.?|grades?)'
const WHOLE_BAND_RE = new RegExp(
  `^(?:(?:grades?|от)\\s+)?${ITEM}\\s*${GRADE_WORD}?(?:\\s*(?:-|до|to)\\s*${ITEM})?\\s*${GRADE_WORD}?\\.?$`,
  'u',
)
const PRESCHOOL_RE = new RegExp(`^(?:${PRESCHOOL})$`, 'u')
// A range inside free text ("PK–7: full payment"), not part of a date, time or longer number.
const RANGE_IN_TEXT_RE = /(?<![\p{L}\p{N}.:])(пгу|пук|пк|пг|pk|[ivx]{1,4}|\d{1,2})\s*-\s*([ivx]{1,4}|\d{1,2})(?![\p{L}\p{N}]|\.\d)/gu
// Bare numbers ("3-6") are grades only when grade words frame them, or when they open the
// plan name as its label ("8–12: full payment"); a kindergarten's "3-6 години" is ages, and
// "Вноски 1-2:" counts instalments.
const GRADE_WORD_RE = new RegExp(GRADE_WORD, 'u')
const GRADES_BEFORE_RE = /(?:grades?|класове|клас)\s*$/u
const GRADES_AFTER_RE = /^\.?\s*(?:клас|кл(?!\p{L})|grades?(?!\p{L}))/u
const LABEL_COLON_RE = /^\.?\s*:/u
const AGES_AFTER_RE = /^\s*(?:г\.|г(?!\p{L})|год|y(?:ea)?rs?(?!\p{L}))/u

function normalize(text) {
  return String(text || '')
    .toLocaleLowerCase('bg')
    .replace(/[–—]/g, '-')
    .replace(/х/g, 'x') // Cyrillic "Х" is often typed for the Roman ten
    .replace(/і/g, 'i') // and Cyrillic "І" for the Roman one (568's "I - VIІ клас")
    .replace(/\s+/g, ' ')
    .trim()
}

// Grades written as words: "ПЪРВИ – ТРЕТИ КЛАС", "СЕДМИ КЛАС", "Първи клас" (571, 300).
const GRADE_WORDS = {
  първи: 1, втори: 2, трети: 3, четвърти: 4, пети: 5, шести: 6, седми: 7, осми: 8, девети: 9,
  десети: 10, единадесети: 11, единайсети: 11, дванадесети: 12, дванайсети: 12,
}
const GRADE_WORD_ALT = Object.keys(GRADE_WORDS).join('|')
const GRADE_WORD_ITEM = `(${GRADE_WORD_ALT})`

function gradeOf(token) {
  if (!token) return null
  if (Object.hasOwn(GRADE_WORDS, token)) return GRADE_WORDS[token]
  if (PRESCHOOL_RE.test(token)) return 0
  if (/^\d+$/.test(token)) {
    const value = Number(token)
    return value <= 12 ? value : null
  }
  return ROMAN[token] ?? null
}

function band(fromToken, toToken) {
  const from = gradeOf(fromToken)
  const to = toToken ? gradeOf(toToken) : from
  if (from == null || to == null || from > to) return null
  return { from, to }
}

/** The grades a whole age-group text names, `{ from, to }`, or null if it says anything else. */
export function parseGradeBand(text) {
  const normalized = normalize(text)
  const match = normalized.match(WHOLE_BAND_RE)
  if (!match) return null
  // A bare "3-6" or "5" is as likely ages as grades: it needs a grade word, a Roman
  // numeral or a preschool name.
  const bare = [match[1], match[2]].every(token => !token || /^\d+$/.test(token))
  if (bare && !GRADE_WORD_RE.test(normalized)) return null
  return band(match[1], match[2])
}

/** Every grade range written inside free text (a plan name), widest span, or null. */
export function gradeRangeInText(text) {
  let found = null
  const normalized = normalize(text)
  for (const match of normalized.matchAll(RANGE_IN_TEXT_RE)) {
    const before = normalized.slice(0, match.index)
    const after = normalized.slice(match.index + match[0].length)
    // "ПГ-6 г." is the preschool year for six-year-olds, not preschool to grade 6.
    if (AGES_AFTER_RE.test(after)) continue
    const framed = PRESCHOOL_RE.test(match[1])
      || GRADES_BEFORE_RE.test(before)
      || GRADES_AFTER_RE.test(after)
      || (match.index === 0 && LABEL_COLON_RE.test(after))
    if (!framed) continue
    const range = band(match[1], match[2])
    if (range && range.from < range.to) {
      found = found
        ? { from: Math.min(found.from, range.from), to: Math.max(found.to, range.to) }
        : range
    }
  }
  return found
}

// Grades named inside free text: "8. клас", "от 4 до 7 клас", "1-4 клас", "Grade 1",
// "Grades 2 to 4". A number counts only beside a grade word.
// An ordinal ending is allowed: "от 1-ви до 7-ми клас", "1st grade".
const GRADE_ITEM = '(\\d{1,2}|[ivx]{1,4})(?:\\.|-?(?:ви|ри|ти|ми|ст|st|nd|rd|th)(?![\\p{L}]))?'
const GRADES_IN_TEXT_RES = [
  new RegExp(`(?<![\\p{L}\\p{N}.])(?:от\\s+)?${GRADE_ITEM}\\s*(?:-|до)\\s*${GRADE_ITEM}\\s*(?:клас|кл(?!\\p{L}))`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}.])${GRADE_ITEM}\\s*(?:клас|кл(?!\\p{L}))`, 'gu'),
  new RegExp(`(?<![\\p{L}])grades?\\s+${GRADE_ITEM}(?:\\s*(?:-|to)\\s*${GRADE_ITEM})?(?![\\p{L}\\p{N}])`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}])(\\d{1,2})(?:st|nd|rd|th)\\s+grade(?![\\p{L}])`, 'gu'),
  // Not "Подготовка за първи клас" (a preschool course), not "първи класиран" (top-ranked), and
  // not the last word of a list ("седми и осми клас" is left unread rather than read as grade 8).
  new RegExp(
    `(?<![\\p{L}])(?<!(?:подготовка|готови|готовност)\\s+за\\s+|прием\\s+в\\s+)(?<!(?:${GRADE_WORD_ALT})\\s*(?:,|и)\\s*)`
      + `${GRADE_WORD_ITEM}(?:\\s*(?:-|до)\\s*${GRADE_WORD_ITEM})?\\s*(?:клас(?:ове)?|кл\\.?)(?!\\p{L})`,
    'gu',
  ),
]

// A list of grades: "7, 8, 9, 10, 11, 12 клас", "1, 2, 3, 4, 5, 6 и 7 клас" (170, 520). Only
// a run of consecutive grades is a band; "1 и 5 клас" is not grades 1 to 5.
const GRADE_LIST_RE = /(?<![\p{L}\p{N}.])((?:\d{1,2}|[ivx]{1,4})(?:\s*(?:,|и|and)\s*(?:\d{1,2}|[ivx]{1,4}))+)\.?\s*(?:клас|кл(?!\p{L}))/gu

function gradeList(text) {
  const grades = text.split(/\s*(?:,|и|and)\s*/).map(gradeOf)
  if (grades.some(grade => grade == null)) return null
  const consecutive = grades.every((grade, index) => index === 0 || grade === grades[index - 1] + 1)
  return consecutive ? { from: grades[0], to: grades[grades.length - 1] } : null
}

// School stages by name, when a whole part of the text is the stage ("Гимназия",
// "Начален и Прогимназиален етап", "Гимназия / 8 – 10. клас"); a school called "Частна
// гимназия …" may teach grades 1-12, and "Начално плащане" is a first payment.
const STAGE_WORDS = [
  ['начален', 1, 4],
  ['прогимназиален', 5, 7],
  ['гимназиален', 8, 12],
]
const STAGE_WORD = STAGE_WORDS.map(([word]) => word).join('|')
const STAGE_PART_RE = new RegExp(
  `^(?:(?:${STAGE_WORD})(?:\\s*(?:,|и)\\s*(?:${STAGE_WORD}))*\\s+(?:етап|етапи|курс)|гимназия|primary school|middle school|high school)$`,
  'u',
)
const STAGE_BANDS = [
  [/(?<![\p{L}])начален|primary school/u, 1, 4],
  [/прогимназиален|middle school/u, 5, 7],
  [/(?<![\p{L}])гимнази(?:ален|я)|high school/u, 8, 12],
]
// "Предучилищен и от 1-ви до 7-ми клас" (630): preschool listed with grades.
const PRESCHOOL_WITH_GRADES_RE = /(?<![\p{L}])предучилищ(?:ен|на|но)\s+и\s/u
// An English kindergarten opening a range of grades starts before grade 1: 506's
// "Kindergarten – Grade 5" (priceRows.js adds the third group). Not "Pre-Kindergarten", and
// not a kindergarten alone.
const KINDERGARTEN_TO_GRADE_RE = /(?<![\p{L}-])kindergarten\s*(?:-|to|through)\s*(?:grades?\s*)?\d/u

function stageBand(text) {
  let found = null
  for (const part of text.split(/\s*[/|]\s*/)) {
    if (!STAGE_PART_RE.test(part)) continue
    for (const [re, from, to] of STAGE_BANDS) {
      if (re.test(part)) found = widen(found, { from, to })
    }
  }
  return found
}

function widen(found, range) {
  if (!range) return found
  return found ? { from: Math.min(found.from, range.from), to: Math.max(found.to, range.to) } : range
}

/** The grades free text names, by number beside a grade word or by school stage, or null. */
export function gradesNamedIn(text) {
  const normalized = normalize(text)
  let found = widen(gradesInText(text), stageBand(normalized))
  if (found && (PRESCHOOL_WITH_GRADES_RE.test(normalized) || KINDERGARTEN_TO_GRADE_RE.test(normalized))) {
    found = widen(found, { from: 0, to: 0 })
  }
  return found
}

/** Every grade free text names beside a grade word, as one widest span, or null. */
export function gradesInText(text) {
  const normalized = normalize(text)
  let found = gradeRangeInText(text)
  for (const re of GRADES_IN_TEXT_RES) {
    for (const match of normalized.matchAll(re)) {
      found = widen(found, band(match[1], match[2]))
    }
  }
  for (const match of normalized.matchAll(GRADE_LIST_RE)) found = widen(found, gradeList(match[1]))
  return found
}

/**
 * The grades a price row is for: its age group, widened by an overlapping grade range its
 * plan name writes out (171's "PK–7: full payment" filed under "ПК" covers PK to grade 7).
 * Null when the age group names no grades.
 */
export function rowGradeBand(price) {
  const named = gradeRangeInText(price?.plan_name)
  const band = parseGradeBand(price?.age_group)
  if (!band) return null
  if (!named || named.from > band.to + 1 || named.to < band.from - 1) return band
  return { from: Math.min(band.from, named.from), to: Math.max(band.to, named.to) }
}

/** A grade band in the UI language: "Preschool", "Grade 5", "Grades 8–12", "Preschool to grade 7". */
export function gradeBandLabel({ from, to }, t) {
  if (from === 0 && to === 0) return t('pricing.grades.preschool')
  if (from === 0) return t('pricing.grades.preschoolTo', { to })
  if (from === to) return t('pricing.grades.one', { n: from })
  return t('pricing.grades.range', { from, to })
}
