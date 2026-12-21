import test from 'node:test'
import assert from 'node:assert/strict'

import { isClosedGroupFee, isHalfDay, periodFromLabel, priceCategory, priceTerms, periodUnknown, pricePeriod, rowAgeGroupKeys, rowsForAgeGroup, splitRowsForAgeGroup } from './priceRows.js'

test('periodFromLabel: the period a fee name states', () => {
  const cases = {
    'ГОДИШНА ТАКСА': 'yearly',
    'Годишна такса за 8. клас за учебната 2027/2028 година / Плащане на една вноска': 'yearly',
    'Месечната такса за яслена група': 'monthly',
    'Ежемесечно заплащане': 'monthly',
    'Monthly fee': 'monthly',
    'Занималня / Таксата за първи срок': 'term',
    'Такса за семестър': 'semester',
    'Semi-annual payment': 'semester',
    'Annual fee': 'yearly',
    'Такса на срок': 'term',
    'Такса за I срок': 'term',
    'Такса за срок': 'term',
    'Първи срок': 'term',
    'I-ви срок': 'term',
    'за първия срок': 'term',
  }
  for (const [label, period] of Object.entries(cases)) assert.equal(periodFromLabel(label), period, label)
})

test('periodFromLabel: ages, one-off payments, two periods or none state no period', () => {
  for (const label of [
    'Куклен театър за 5-годишните деца',
    'Група за 6 месечни бебета',
    'Еднократно плащане', // the year's tuition paid at once
    'Годишна такса, платима месечно',
    'Регистрационна такса',
    'Еднократно плащане при записване в срок до 30.06', // a deadline, not a term
    'Записване в срок',
    'Long-term discount',
    'Записване за срок от 1 година',
    'Договор на срок от 1 година',
    'Отстъпка по случай годишнината на училището',
    '',
    null,
  ]) assert.equal(periodFromLabel(label), null, String(label))
})

test('pricePeriod: a stored period wins over the name', () => {
  assert.equal(pricePeriod({ period: 'monthly', plan_name: 'Годишна такса' }), 'monthly')
  assert.equal(pricePeriod({ period: null, plan_name: 'Годишна такса' }), 'yearly')
  assert.equal(pricePeriod({ period: null, plan_name: 'Full-day Program' }), null)
})

test('rowAgeGroupKeys: kindergarten groups, grades and stored keys', () => {
  const keys = (age_group, plan_name) => [...rowAgeGroupKeys({ age_group, plan_name })].sort()
  assert.deepEqual(keys('Детска градина', 'Детска градина / Първа и Втора група от възраст: 3г. – 4г.'), ['first', 'second'])
  assert.deepEqual(keys(null, 'Трета и Четвърта група'), ['preschool', 'third'])
  assert.deepEqual(keys('1-ва група', null), ['first'])
  assert.deepEqual(keys('Месечната такса за яслена група', null), ['nursery'])
  assert.deepEqual(keys('ПК', null), ['preschool'])
  assert.deepEqual(keys('VIII - XII клас', null), ['grade_8_12'])
  assert.deepEqual(keys('ПК', 'PK–7: full payment'), ['grade_1_4', 'grade_5_7', 'preschool'])
  assert.deepEqual(keys('third', null), ['third'])
  assert.deepEqual(keys(null, 'Група 3-6 години'), [])
  assert.deepEqual(keys(null, 'Full-day Program'), [])
  // A range of groups includes the ones between.
  assert.deepEqual(keys(null, 'Първа - трета група'), ['first', 'second', 'third'])
  assert.deepEqual(keys(null, '1-3 група'), ['first', 'second', 'third'])
  // The preschool year by its official names.
  assert.deepEqual(keys('Предучилищна група', null), ['preschool'])
  assert.deepEqual(keys(null, 'Такса ПГ'), ['preschool'])
  // "Ясла" in the name of a place that is also a kindergarten names no one group.
  assert.deepEqual(keys('ДГ и ясла „Звездица“', 'Целодневна'), [])
  assert.deepEqual(keys('Детска ясла и градина', null), [])
  for (const both of ['Ясли и ДГ', 'ДГ / ясла', 'Ясла/ДГ', 'ясла, градина', 'Яслена и градинска група']) {
    assert.deepEqual(keys(both, null), [], both)
  }
  assert.deepEqual(keys('Частна Детска Ясла ,,Йор Кидс“', null), ['nursery'])
  assert.deepEqual(keys('Детска градина „Слънце“ / Яслена група', null), ['nursery'])
  assert.deepEqual(keys('ДГ „Слънце“', 'Ясла'), ['nursery'])
  // "ПГ-6 г." is the preschool year for six-year-olds, not preschool to grade 6.
  assert.deepEqual(keys(null, 'Такса ПГ-6 г.'), ['preschool'])
  // Grades written in the plan name or a free-text age group (Codex review).
  assert.deepEqual(keys(null, 'Grade 1 / annual tuition'), ['grade_1_4'])
  assert.deepEqual(keys(null, '8. клас'), ['grade_8_12'])
  assert.deepEqual(keys(null, 'Ученици от 4 до 7 клас'), ['grade_1_4', 'grade_5_7'])
  assert.deepEqual(keys('Годишна такса за 8. клас за учебната 2026/2027 год', null), ['grade_8_12'])
  // A count of groups is not a group.
  assert.deepEqual(keys(null, '2 групи по 12 деца'), [])
  assert.deepEqual(keys(null, 'Програма за 3 групи'), [])
})

test('rowsForAgeGroup: only the chosen group, plus rows naming none', () => {
  const first = { id: 1, age_group: 'Първа група' }
  const second = { id: 2, age_group: 'Втора група' }
  const general = { id: 3, plan_name: 'Целодневно' }
  assert.deepEqual(rowsForAgeGroup([first, second, general], 'first'), [first, general])
  assert.deepEqual(rowsForAgeGroup([first, second], 'third'), [])
  assert.deepEqual(rowsForAgeGroup([first, second], null), [first, second])
  // No row names a group: nothing to choose by.
  assert.deepEqual(rowsForAgeGroup([general], 'third'), [general])
})

test('splitRowsForAgeGroup: fees naming only other ages set aside, fees naming none kept', () => {
  const grades1to4 = { id: 1, category: 'tuition', age_group: '1-4 клас' }
  const grades5to7 = { id: 2, category: 'tuition', age_group: 'V - VII клас' }
  const grades1to7 = { id: 3, category: 'tuition', plan_name: 'Годишна такса 1-7 клас' }
  const registration = { id: 4, category: 'registration', plan_name: 'Такса записване' }
  const rows = [grades1to4, grades5to7, grades1to7, registration]
  assert.deepEqual(splitRowsForAgeGroup(rows, 'grade_5_7'), {
    forGroup: [grades5to7, grades1to7, registration],
    otherAges: [grades1to4],
  })
  // Nothing for the age: everything is another age's.
  assert.deepEqual(splitRowsForAgeGroup([grades1to4], 'grade_8_12'), { forGroup: [], otherAges: [grades1to4] })
  // No age, or a ?group= we do not know, sets nothing aside.
  assert.deepEqual(splitRowsForAgeGroup(rows, null), { forGroup: rows, otherAges: [] })
  assert.deepEqual(splitRowsForAgeGroup(rows, 'grade_9'), { forGroup: rows, otherAges: [] })
})

test('pricePeriod: tuition paid in one payment is yearly; other fees are not', () => {
  assert.equal(pricePeriod({ category: 'tuition', plan_name: 'Гимназия / Плащане на 1 вноска', period: null }), 'yearly')
  assert.equal(pricePeriod({ category: 'registration', plan_name: 'Плащане на 1 вноска', period: null }), null)
  assert.equal(pricePeriod({ category: 'tuition', plan_name: 'Месечна такса / Плащане на една вноска', period: null }), 'monthly')
})

test('rowAgeGroupKeys: school stages and ordinal grades in a name', () => {
  const keys = (age_group, plan_name) => [...rowAgeGroupKeys({ age_group, plan_name })].sort()
  assert.deepEqual(keys(null, 'Гимназия'), ['grade_8_12'])
  assert.deepEqual(keys('Начален и Прогимназиален етап', null), ['grade_1_4', 'grade_5_7'])
  assert.deepEqual(keys(null, 'Прогимназиален етап'), ['grade_5_7'])
  assert.deepEqual(keys(null, 'Предучилищен и от 1-ви до 7-ми клас'), ['grade_1_4', 'grade_5_7', 'preschool'])
  assert.deepEqual(keys(null, 'Такса 5-ти клас'), ['grade_5_7'])
  assert.deepEqual(keys(null, '1st grade'), ['grade_1_4'])
})

test('rowAgeGroupKeys: a school named "гимназия", "начално плащане" or "предучилищно образование" names no group', () => {
  const keys = (age_group, plan_name) => [...rowAgeGroupKeys({ age_group, plan_name })].sort()
  assert.deepEqual(keys(null, 'Частна гимназия "Св. Климент" — годишна такса'), [])
  assert.deepEqual(keys('СУ и гимназия', null), [])
  assert.deepEqual(keys('Частна профилирана гимназия', null), [])
  assert.deepEqual(keys(null, 'Месечна такса за предучилищно образование'), [])
  assert.deepEqual(keys(null, 'Начално плащане при записване'), [])
  assert.deepEqual(keys(null, 'Гимназия / 8 – 10. клас / Плащане на 1 вноска'), ['grade_8_12'])
  assert.deepEqual(keys(null, 'ПГУ от 15.09.2026г. / Годишна такса'), ['preschool'])
})

test('periodUnknown: not for registration fees or uniform items, which are paid once by nature', () => {
  assert.equal(periodUnknown({ category: 'registration', plan_name: 'такса кандидатстване', period: null }), false)
  assert.equal(periodUnknown({ category: 'uniforms', plan_name: 'Тениска с къс ръкав', period: null }), false)
  assert.equal(periodUnknown({ category: 'food', plan_name: 'Храна обяд', period: null }), true)
  assert.equal(periodUnknown({ category: 'food', plan_name: 'Месечна такса храна', period: null }), false)
})

test('isClosedGroupFee: special needs, returning pupils and staff children only', () => {
  for (const row of [
    { plan_name: 'Ученици със СОП' },
    { plan_name: 'FOR SEPTEMBER-MAY/JUNE — returning children with signed contracts before 31.05.2026' },
    { pricing_context: { notes: 'For returning students with signed contracts before 30.04.2025.' } },
    { age_group: 'Деца на служители' },
    { pricing_context: { plan_name_en: 'Pupils with special educational needs' } },
  ]) {
    assert.equal(isClosedGroupFee(row), true, JSON.stringify(row))
  }
  for (const row of [
    { plan_name: 'FOR SEPTEMBER-MAY/JUNE — new children' },
    { plan_name: 'Такса обучение / При записване след 20.02.2026 г.' },
    { plan_name: 'Сопрано и пиано' },
    { plan_name: 'Senior school' },
    { age_group_en: 'Sen. school' },
    { plan_name: 'Tuition', pricing_context: { notes: 'Same fee for new and returning students' } },
    { plan_name: 'Tuition', pricing_context: { notes: '5% for siblings of current pupils' } },
  ]) {
    assert.equal(isClosedGroupFee(row), false, JSON.stringify(row))
  }
})

test('priceTerms: the terms a fee name puts a price on, null for the regular price', () => {
  const cases = {
    'промоционална такса за първите 3 месеца': 'promotion',
    'Коледна отстъпка за първите 5 сключени договора за обучение': 'promotion',
    'Total tuition fees (year) — 2nd child (-9%)': 'discount',
    'за второ дете от семейството с отстъпка': 'discount',
    'Company < 50 employees (+5%)': 'discount',
    'Еднократно плащане за 6 месеца': 'prepaid',
    'Еднократно плащане за цяла година': 'prepaid',
    'Целодневно обучение, при предплащане на таксата за 12 месеца': 'prepaid',
    'при разсрочено плащане': 'instalments',
    'На две равни вноски': 'instalments',
    'Целодневно обучение; абонамент на 2 вноски': 'instalments',
    'Еднократно плащане': 'one_payment',
    'Целодневно обучение; абонамент на 1 вноска': 'one_payment',
    'Подготвителен клас / ПУК 1 / Плащане на 1 вноска': 'one_payment',
  }
  for (const [name, terms] of Object.entries(cases)) assert.equal(priceTerms({ plan_name: name }), terms, name)
  // The English name counts too.
  assert.equal(priceTerms({ plan_name: 'x', pricing_context: { plan_name_en: 'Paid for a whole year at once' } }), 'prepaid')
  for (const name of [null, 'целодневно гледане', 'Цял ден, при месечно плащане', 'annual subscription',
    'monthly enrollment', 'Total tuition fees (year) — 1st child', 'Total Fee for New Students', 'Пълен ден',
    'Месечна такса, платима авансово', 'Намалена програма (до 13:00)', 'Reduced hours (8:00-13:00)',
    'Целодневна група (първите 2 месеца адаптация)']) {
    assert.equal(priceTerms({ plan_name: name }), null, String(name))
  }
})

test('a deposit is listed apart from the registration fees it is filed with', () => {
  assert.equal(priceCategory({ category: 'registration', pricing_context: { deposit: true } }), 'deposit')
  assert.equal(priceCategory({ category: 'registration', pricing_context: { deposit: false } }), 'registration')
  assert.equal(priceCategory({ category: 'registration' }), 'registration')
  // Only a registration row: a deposit filed as tuition is withheld by the API, not relabelled.
  assert.equal(priceCategory({ category: 'tuition', pricing_context: { deposit: true } }), 'tuition')
})

test('isHalfDay: part-day care by its words or its hours, never a full day or a date', () => {
  for (const name of ['Полудневен престой', 'посещението на половин ден', 'Half-day Program', 'до 13:00 часа', 'до 13.00 ч.', 'Престой до 13 часа', '8:00 – 13:00', 'ПЪРВИ ВАРИАНТ — 8:00 – 13 часа']) {
    assert.equal(isHalfDay({ plan_name: name }), true, name)
  }
  for (const name of ['Целодневен престой', 'Full day', 'ВТОРИ ВАРИАНТ — 8:00 – 15.00 часа', 'Записване до 12.05.2026', 'Месечна такса, платима до 12.10', 'Целодневна група, обяд до 12 ч.', null]) {
    assert.equal(isHalfDay({ plan_name: name }), false, String(name))
  }
})

test('priceTerms: "годишно плащане" beside a monthly fee is the year paid at once (199)', () => {
  assert.equal(priceTerms({ plan_name: 'Preschool / Такса / годишно плащане' }), 'one_payment')
  assert.equal(priceTerms({ plan_name: 'x', pricing_context: { plan_name_en: 'Fee / annual payment' } }), 'one_payment')
  assert.equal(priceTerms({ plan_name: 'Годишна такса' }), null)
})

test('rowAgeGroupKeys: English kindergarten, Pre-K and upper-school names (506, 581)', () => {
  const keys = (age_group, plan_name) => [...rowAgeGroupKeys({ age_group, plan_name })].sort()
  // Kindergarten is the 5 year olds' year, so a third-group parent sees these fees too.
  assert.deepEqual(keys('Kindergarten – Grade 5', 'Total Fee for New Students'), ['grade_1_4', 'grade_5_7', 'preschool', 'third'])
  assert.deepEqual(keys('Kindergarten to Grade 5', null), ['grade_1_4', 'grade_5_7', 'preschool', 'third'])
  assert.deepEqual(keys('Pre–K', null), ['first', 'second'])
  assert.deepEqual(keys('Pre-Kindergarten', 'Total Fee for New Students'), ['first', 'second'])
  assert.deepEqual(keys('Pre-K', null), ['first', 'second'])
  assert.deepEqual(keys('Grade 6 – Grade 8', null), ['grade_5_7', 'grade_8_12'])
  assert.deepEqual(keys('IGCSE first year', null), ['grade_8_12'])
  assert.deepEqual(keys('Second year A Level', null), ['grade_8_12'])
  // A kindergarten alone may be every group, so it names none.
  assert.deepEqual(keys('Kindergarten', null), [])
  assert.deepEqual(keys(null, 'Learning support Level 3'), [])
  assert.deepEqual(keys(null, 'Support at a level 2 intensity'), [])
})

test('rowAgeGroupKeys: an English "preparatory group" is the preschool year (555)', () => {
  assert.ok(rowAgeGroupKeys({ age_group: 'PREPARATORY GROUP | YEAR 2' }).has('preschool'))
})

test('rowAgeGroupKeys: French school stages (505)', () => {
  const keys = age_group => [...rowAgeGroupKeys({ age_group })].sort()
  assert.deepEqual(keys('Très petite section — 1er enfant'), ['nursery'])
  assert.deepEqual(keys('Petite, moyenne, grande section — 2ème enfant'), ['first', 'second', 'third'])
  assert.deepEqual(keys('Élémentaire — 1er enfant'), ['grade_1_4', 'preschool'])
  assert.deepEqual(keys('Collège — 1er enfant'), ['grade_5_7', 'grade_8_12'])
  assert.deepEqual(keys('Lycée — 1er enfant'), ['grade_8_12'])
})

test('sibling and employer rates are not the regular price (505)', () => {
  assert.equal(priceTerms({ age_group: 'Élémentaire — 4ème enfant', plan_name: 'Total droits scolaires' }), 'discount')
  assert.equal(priceTerms({ age_group: 'Élémentaire — 1er enfant', plan_name: 'Total droits scolaires' }), null)
  assert.equal(isClosedGroupFee({ plan_name: 'Entreprise ≥ 50', pricing_context: { plan_name_en: 'Company ≥ 50' } }), true)
  assert.equal(isClosedGroupFee({ plan_name: 'Entreprise < 50' }), true)
  assert.equal(isClosedGroupFee({ plan_name: 'Total droits scolaires (l\'année)' }), false)
})

test('rowAgeGroupKeys: a bare "Предучилищна" names the preschool year (520)', () => {
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'Предучилищна', plan_name: 'Стандартна такса' })], ['preschool'])
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'Подготвителна' })], ['preschool'])
  assert.deepEqual([...rowAgeGroupKeys({ age_group: null, plan_name: 'Предучилищна' })], ['preschool'])
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'Предучилищна подготовка по английски' })], [])
})

test('rowAgeGroupKeys: worded grades (571)', () => {
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'ПЪРВИ – ТРЕТИ КЛАС' })], ['grade_1_4'])
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'СЕДМИ КЛАС' })], ['grade_5_7'])
  // 581's "Reception year" is its intensive 8th-grade year, so no guess is made.
  assert.deepEqual([...rowAgeGroupKeys({ age_group: 'Reception year', plan_name: 'Reception year' })], [])
  assert.deepEqual([...rowAgeGroupKeys({ age_group: null, plan_name: 'Подготовка за първи клас' })], [])
})
