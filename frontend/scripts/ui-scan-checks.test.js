import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildDictionaryIndex,
  euroAmounts,
  findImplausiblePrices,
  findJunk,
  findLev,
  findMissingPrice,
  findRawKeys,
  findWrongLanguage,
  schoolTexts,
  textFindings,
} from './ui-scan-checks.js'

const index = buildDictionaryIndex({
  bg: { ageGroups: { first: 'Първа група' }, pricing: { title: 'Такси', currency: 'EUR' } },
  en: { ageGroups: { first: 'First group' }, pricing: { title: 'Fees', currency: 'EUR' } },
})

test('findRawKeys flags translation keys shown as text, including ones built from data', () => {
  const texts = ['ageGroups.Grade 0', 'Fees: pricing.per.month', 'www.ageGroups.com', 'Първа група']
  assert.deepEqual(findRawKeys(texts, index.namespaces).map(f => f.text), ['ageGroups.Grade 0', 'Fees: pricing.per.month'])
})

test('findJunk flags values leaked from code, not words that contain them', () => {
  const texts = ['NaN', 'Fee: undefined EUR', '[object Object]', 'Hello {{name}}', 'nullable', 'Nancy', 'Annulled']
  assert.deepEqual(findJunk(texts).map(f => f.text), ['NaN', 'Fee: undefined EUR', '[object Object]', 'Hello {{name}}'])
})

test('findLev flags lev prices but not words containing лв', () => {
  assert.deepEqual(findLev(['1 200 лв.', '1200 BGN', 'Цена 300лв', 'Плевен', 'хлв']).map(f => f.text), ['1 200 лв.', '1200 BGN', 'Цена 300лв'])
})

test('euroAmounts reads both locales, ranges and decimals', () => {
  assert.deepEqual(euroAmounts('1 200 €'), [1200])
  assert.deepEqual(euroAmounts('€1,200–€1,500 / month'), [1200, 1500])
  assert.deepEqual(euroAmounts('1,200–1,500 EUR'), [1200, 1500])
  assert.deepEqual(euroAmounts('12,50 €'), [12.5])
  assert.deepEqual(euroAmounts('Grade 1 · 950 EUR'), [950])
  assert.deepEqual(euroAmounts('2025/2026'), [])
})

test('findImplausiblePrices flags amounts outside the sane range', () => {
  assert.deepEqual(findImplausiblePrices(['0 EUR', '€950', '120 000 €']).map(f => f.text), ['0 EUR', '120 000 €'])
})

test('findMissingPrice flags a priced school whose page shows no euro amount', () => {
  const priced = { pricing: [{ amount: 900, currency: 'EUR' }] }
  assert.equal(findMissingPrice(['Fees', 'Price on request'], priced).length, 1)
  assert.equal(findMissingPrice(['€900 / month'], priced).length, 0)
  assert.equal(findMissingPrice(['Fees'], { pricing: [{ amount: null }] }).length, 0)
  assert.equal(findMissingPrice(['Fees'], {}).length, 0)
})

test('findWrongLanguage flags the other language’s UI strings, never shared or short ones', () => {
  assert.deepEqual(findWrongLanguage(['First group', 'Такси', 'EUR'], 'bg', index.foreignStrings).map(f => f.text), ['First group'])
  assert.deepEqual(findWrongLanguage(['Първа група', 'Fees'], 'en', index.foreignStrings).map(f => f.text), ['Първа група'])
})

test('findMissingPrice skips state schools and prices in other currencies', () => {
  assert.equal(findMissingPrice(['Fees'], { school_type: 'state', pricing: [{ amount: 900, currency: 'EUR' }] }).length, 0)
  assert.equal(findMissingPrice(['Fees'], { pricing: [{ amount: 900, currency: 'USD' }] }).length, 0)
  assert.equal(findMissingPrice(['Fees'], { pricing: [{ amount: '900.00', currency: 'BGN' }] }).length, 1)
})

test('findRawKeys ignores domains and e-mail addresses', () => {
  assert.deepEqual(findRawKeys(['https://search.bg', 'info@map.com'], index.namespaces), [])
})

test('euroAmounts reads the non-breaking spaces Intl uses in bg-BG', () => {
  assert.deepEqual(euroAmounts(new Intl.NumberFormat('bg-BG', { style: 'currency', currency: 'EUR' }).format(12345.5)), [12345.5])
})

test('findWrongLanguage skips text the page marks as the other language', () => {
  assert.deepEqual(findWrongLanguage(['Такси'], 'en', index.foreignStrings, new Set(['Такси'])), [])
})

test('a school\'s own data in the page language is never the wrong language', () => {
  const index = buildDictionaryIndex({ bg: { names: { cambridge: 'Кеймбридж' } }, en: { names: { cambridge: 'Cambridge' } } })
  assert.equal(textFindings(['Cambridge'], { lang: 'bg', index, otherLanguageTexts: new Set() }).length, 1)
  const payload = { attributes_i18n: { bg: { special_programs: ['Cambridge'] }, en: { special_programs: ['Cambridge'] } } }
  const found = textFindings(['Cambridge'], { lang: 'bg', index, schoolPayload: payload, otherLanguageTexts: new Set() })
  assert.deepEqual(found.filter(f => f.check === 'wrong-language'), [])
  assert.deepEqual([...schoolTexts(payload)], ['Cambridge'])
  // A compare page has no single school, only the schools it loaded.
  const onCompare = textFindings(['Cambridge'], { lang: 'bg', index, loadedSchools: [{}, payload], otherLanguageTexts: new Set() })
  assert.deepEqual(onCompare.filter(f => f.check === 'wrong-language'), [])
  // English left in the Bulgarian data only is still the wrong language.
  const untranslated = { attributes_i18n: { bg: { special_programs: ['Cambridge'] }, en: { special_programs: ['Cambridge classes'] } } }
  assert.equal(textFindings(['Cambridge'], { lang: 'bg', index, schoolPayload: untranslated, otherLanguageTexts: new Set() }).length, 1)
})
