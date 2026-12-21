import test from 'node:test'
import assert from 'node:assert/strict'

import { gradeBandLabel, gradeRangeInText, gradesInText, gradesNamedIn, parseGradeBand } from './gradeBand.js'

test('parseGradeBand: the grade texts schools write', () => {
  const cases = {
    'ПК': { from: 0, to: 0 },
    'ПГ': { from: 0, to: 0 },
    'VIII - XII клас': { from: 8, to: 12 },
    'ХI клас': { from: 11, to: 11 }, // Cyrillic Х typed for X
    '5. клас': { from: 5, to: 5 },
    '1 - 12 клас': { from: 1, to: 12 },
    'ПК – 12. клас': { from: 0, to: 12 },
    'от 1 до 4 клас': { from: 1, to: 4 },
    'Grades 2 - 4': { from: 2, to: 4 },
    'Grade 1': { from: 1, to: 1 },
  }
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(parseGradeBand(text), expected, text)
})

test('parseGradeBand: anything more than grades is not read', () => {
  for (const text of [
    'Детска градина',
    '„Образователни ресурси и учебни практики“ (ПК',
    'Годишна такса за 8. клас за учебната 2027/2028 год',
    '13 клас',
    '7 - 3 клас',
    '3-6', // ages as likely as grades without a grade word
    '0-3',
    '3',
    'от 3 до 6',
    '',
    null,
  ]) assert.equal(parseGradeBand(text), null, String(text))
})

test('gradeRangeInText: a grade range in a plan name, not dates, times or ages', () => {
  assert.deepEqual(gradeRangeInText('PK–7: full payment, enrolment after 20.02.2026'), { from: 0, to: 7 })
  assert.deepEqual(gradeRangeInText('8–12: full payment'), { from: 8, to: 12 })
  assert.deepEqual(gradeRangeInText('Такса 1-4 клас'), { from: 1, to: 4 })
  assert.deepEqual(gradeRangeInText('Grades 1-4'), { from: 1, to: 4 })
  for (const text of [
    'Full payment with Christmas discount (valid for first 7 contracts)',
    '2 x 3490 € by 20.02.2026 - 30.03',
    'Група 3-6 години',
    'Целодневно 8:00-12:00',
    'Plan 1-2',
    'Plan 1-2: monthly',
    'Вноски 1-2: по 1500',
    'Payment 1-10: Sep-Jun',
    null,
  ]) assert.equal(gradeRangeInText(text), null, String(text))
})

test('gradeBandLabel: one label per shape', () => {
  const t = (key, vars) => `${key}${vars ? JSON.stringify(vars) : ''}`
  assert.equal(gradeBandLabel({ from: 0, to: 0 }, t), 'pricing.grades.preschool')
  assert.equal(gradeBandLabel({ from: 0, to: 7 }, t), 'pricing.grades.preschoolTo{"to":7}')
  assert.equal(gradeBandLabel({ from: 5, to: 5 }, t), 'pricing.grades.one{"n":5}')
  assert.equal(gradeBandLabel({ from: 8, to: 12 }, t), 'pricing.grades.range{"from":8,"to":12}')
})

test('gradesInText: single grades and worded ranges beside a grade word, never bare numbers', () => {
  assert.deepEqual(gradesInText('Grade 1 / annual tuition'), { from: 1, to: 1 })
  assert.deepEqual(gradesInText('Ученици от 4 до 7 клас'), { from: 4, to: 7 })
  assert.deepEqual(gradesInText('1-4 клас и 5-7 клас'), { from: 1, to: 7 })
  assert.deepEqual(gradesInText('Grades 2 to 4'), { from: 2, to: 4 })
  for (const text of ['Такса 2 x 3490', '12 месеца', '20.02.2026', 'Групи 3-6 години', null]) {
    assert.equal(gradesInText(text), null, String(text))
  }
})

test('gradesNamedIn: a list of consecutive grades, ПУК, and a Cyrillic І in a Roman numeral', () => {
  const cases = {
    '7, 8, 9, 10, 11, 12 клас': { from: 7, to: 12 },
    '1, 2, 3 клас': { from: 1, to: 3 },
    '1, 2, 3, 4, 5, 6 и 7 клас': { from: 1, to: 7 },
    'ПУК – III клас': { from: 0, to: 3 },
    'I - VIІ клас': { from: 1, to: 7 },
  }
  for (const [text, band] of Object.entries(cases)) assert.deepEqual(gradesNamedIn(text), band, text)
  // Not a run: grades 1 and 5 only, never 1 to 5.
  assert.deepEqual(gradesNamedIn('1 и 5 клас'), { from: 5, to: 5 })
})

test('gradesNamedIn: grades written as words (571, 300)', () => {
  const cases = {
    'ПЪРВИ – ТРЕТИ КЛАС': { from: 1, to: 3 },
    'ЧЕТВЪРТИ – ШЕСТИ КЛАС': { from: 4, to: 6 },
    'СЕДМИ КЛАС': { from: 7, to: 7 },
    'ОСМИ – ЕДИНАДЕСЕТИ КЛАС': { from: 8, to: 11 },
    'Първи клас': { from: 1, to: 1 },
    'от първи до седми клас': { from: 1, to: 7 },
  }
  for (const [text, band] of Object.entries(cases)) assert.deepEqual(gradesNamedIn(text), band, text)
  assert.deepEqual(gradesNamedIn('ПЪРВИ – ТРЕТИ КЛАС И ЧЕТВЪРТИ – ШЕСТИ КЛАС'), { from: 1, to: 6 })
  // Not grades: a first term, a preschool course, top-ranked pupils, a list's last word.
  for (const text of ['Таксата за първи срок', 'Подготовка за първи клас', 'Готови за първи клас',
    'Отстъпка за първи класиран', 'седми и осми клас', 'първи, втори клас']) {
    assert.equal(gradesNamedIn(text), null, text)
  }
})
