/**
 * Coverage for realistic parents: for each child a parent might have (stage, age group,
 * start year), the live data run through the site's own code must give a result at most
 * of the schools that publish the data for it. The flows check that pages work; this
 * checks that a normal parent does not get an empty answer everywhere, as when every
 * kindergarten said "no cut-off" for a 2027 start although 200 had one (#398).
 * No browser: the API answers go through the same functions the pages call.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'

import { ruleSetFor, sofiaToday, stageById, startYearChoices, summaryRowsFor } from '../../src/admission/calculator.js'
import { catchmentUrl, indexCatchments, schoolCatchmentIds } from '../../src/admission/catchments.js'
import { GRADE1_INITIAL, KINDERGARTEN_GROUPS, KINDERGARTEN_INITIAL, kindergartenAgeGroup } from '../../src/admission/inputs.js'
import { CATCHMENT_CAMPAIGNS } from '../../src/admission/loadCatchments.js'
import { kindergartenDistrict, savedVerdictsFor } from '../../src/admission/schoolVerdict.js'
import { usesSofiaKindergartenSystem } from '../../src/utils/admission.js'
import { isInstallmentPlan, statedTuition } from '../../src/utils/pricing.js'
import { isClosedGroupFee, rowAgeGroupKeys } from '../../src/utils/priceRows.js'
import { childFreePlaces, schoolFreePlaces, usableFreePlaces } from '../../src/utils/freePlaces.js'
import { buildOptions } from '../../src/utils/childOptions.js'
import { stageForAgeGroup, yearCost } from '../../src/utils/yearCost.js'
import { API, allSchools, fetchLive } from './live.js'

// A parent should get an answer at no fewer than this share of the schools that publish
// the data for their child. Today's shares are 67–100%; an empty-result bug gives ~0%.
const MIN_SHARE = 0.5
// Fewer schools than this with the data means the data went missing, not the answer.
const MIN_WITH_DATA = 20

function ruleFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? ruleFiles(path) : name.endsWith('.json') ? [path] : []
  })
}
const ruleSets = ruleFiles(fileURLToPath(new URL('../../src/admission/rules', import.meta.url)))
  .map(file => JSON.parse(readFileSync(file, 'utf8')))
const snapshot = file =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../public${catchmentUrl(CATCHMENT_CAMPAIGNS[0], file)}`, import.meta.url)), 'utf8'))
const today = sofiaToday()
const data = { ruleSets, districts: snapshot('districts.json'), catchments: indexCatchments(snapshot('catchments.json')), today }

/** The start years the calculator offers that have rules for this stage. */
const startYears = stage => startYearChoices().filter(year => ruleSetFor(ruleSets, stageById(stage), year, today))

/** Fails with every short persona at once, and logs each share for the run page. */
function assertCoverage(t, results) {
  for (const r of results) t.diagnostic(`${r.persona}: ${r.shown}/${r.withData}`)
  const short = results.filter(r => r.withData < MIN_WITH_DATA || r.shown < MIN_SHARE * r.withData)
  assert.deepEqual(
    short.map(r => `${r.persona}: a result at ${r.shown} of ${r.withData} schools with data`),
    [],
    `realistic parents get an answer at fewer than ${MIN_SHARE * 100}% of schools with the data (or under ${MIN_WITH_DATA} schools have it)`
  )
}

describe('coverage for realistic parents', () => {
  test('kindergarten: saved answers get a cut-off comparison at most kindergartens with one for the child', async t => {
    const kindergartens = (await allSchools()).filter(usesSofiaKindergartenSystem)
    const results = []
    for (const startYear of startYears('kindergarten')) {
      for (let age = 1; age <= 7; age += 1) {
        const birthYear = startYear - age
        const group = kindergartenAgeGroup({ birthYear }, startYear)
        if (!KINDERGARTEN_GROUPS.includes(group)) continue
        // A two-working-parent Sofia family with no priority, as the form fully answered.
        const answers = {
          ...KINDERGARTEN_INITIAL,
          birthYear,
          inSofia: true,
          addressSince: `${startYear - age}-01-15`,
          parentChildSameAddress: true,
          parentActivities: ['working', 'working'],
          nurseryAttended: false,
        }
        let withData = 0
        let shown = 0
        for (const school of kindergartens) {
          const rows = summaryRowsFor(school.admission_info?.cutoff_summary, stageById('kindergarten'))
          if (!rows.some(row => row.age_group === group)) continue
          withData += 1
          const saved = { kindergarten: { startYear, answers: { ...answers, homeDistrict: kindergartenDistrict(school, data.districts) } } }
          const verdict = savedVerdictsFor(school, saved, group, data)[0]
          if (verdict && verdict.verdict !== 'noCutoff') shown += 1
        }
        results.push({ persona: `start ${startYear}, born ${birthYear} (${group})`, withData, shown })
      }
    }
    assert.ok(results.length > 0, 'the calculator offers a start year with kindergarten rules')
    assertCoverage(t, results)
  })

  test("my child's options: a kindergarten family sees most kindergartens with a cut-off placed by chance", async t => {
    const kindergartens = (await allSchools()).filter(usesSofiaKindergartenSystem)
    const results = startYears('kindergarten').map(startYear => {
      const birthYear = startYear - 4
      const group = kindergartenAgeGroup({ birthYear }, startYear)
      const answers = {
        ...KINDERGARTEN_INITIAL,
        birthYear,
        inSofia: true,
        addressSince: `${birthYear}-01-15`,
        parentChildSameAddress: true,
        parentActivities: ['working', 'working'],
        nurseryAttended: false,
      }
      const withCutoff = kindergartens.filter(school =>
        summaryRowsFor(school.admission_info?.cutoff_summary, stageById('kindergarten')).some(row => row.age_group === group))
      // The page's own grouping, with the family living in each kindergarten's district.
      const { groups } = buildOptions(withCutoff, {
        ageGroup: group,
        verdictsFor: school => savedVerdictsFor(school, { kindergarten: { startYear, answers: { ...answers, homeDistrict: kindergartenDistrict(school, data.districts) } } }, group, data),
      })
      const shown = withCutoff.length - groups.unknown.length
      return { persona: `options page, start ${startYear}, born ${birthYear} (${group})`, withData: withCutoff.length, shown }
    })
    assert.ok(results.length > 0, 'the calculator offers a start year with kindergarten rules')
    assertCoverage(t, results)
  })

  test('first grade: a parent in the catchment gets a cut-off comparison at most schools with one', async t => {
    const schools = (await allSchools()).filter(school =>
      schoolCatchmentIds(school).length > 0 &&
      summaryRowsFor(school.admission_info?.cutoff_summary, stageById('grade_1')).length > 0)
    const results = startYears('grade_1').map(startYear => {
      let shown = 0
      for (const school of schools) {
        const address = { check: { schoolId: schoolCatchmentIds(school)[0] }, inCatchment: true, since: `${startYear - 7}-01-15` }
        const saved = { grade_1: { startYear, answers: GRADE1_INITIAL, addresses: [address] } }
        const verdict = savedVerdictsFor(school, saved, 'grade_1_4', data)[0]
        if (verdict && !['noCutoff', 'needsAddress'].includes(verdict.verdict)) shown += 1
      }
      return { persona: `start ${startYear}, in the catchment`, withData: schools.length, shown }
    })
    assert.ok(results.length > 0, 'the calculator offers a start year with first-grade rules')
    assertCoverage(t, results)
  })

  test('preschool: a school the city admits preschool groups to is found for a preschool child', async t => {
    // 25 municipal schools ran preparatory-group rounds but showed grades 1-7 only (#477).
    const schools = (await allSchools()).filter(school => school.education_level !== 'kindergarten' &&
      (school.admission_info?.cutoff_summary || []).some(row => row.stage === 'preparatory'))
    const shown = schools.filter(school => (school.locations || []).some(l => (l.age_groups || []).includes('preschool')))
    assertCoverage(t, [{ persona: 'preschool child, school with a preparatory round', withData: schools.length, shown: shown.length }])
  })

  test('fees: a search for an age the school takes shows a tuition at most schools with tuition', async t => {
    const schools = (await allSchools()).filter(school => (school.pricing || []).some(row => row.category === 'tuition'))
    const groups = new Map()
    for (const school of schools) {
      for (const group of new Set((school.locations || []).flatMap(l => l.age_groups || []))) {
        if (!groups.has(group)) groups.set(group, [])
        groups.get(group).push(school)
      }
    }
    const results = [{ persona: 'no age chosen', withData: schools.length, shown: schools.filter(s => statedTuition(s.pricing)).length }]
    for (const [group, taking] of [...groups].sort()) {
      // Too few schools take this group for a share to mean anything.
      if (taking.length < MIN_WITH_DATA) continue
      results.push({ persona: `age group ${group}`, withData: taking.length, shown: taking.filter(s => statedTuition(s.pricing, { ageGroup: group })).length })
    }
    assertCoverage(t, results)
  })

  test('fees: every age a school lists a tuition for gets a headline fee for that age', async () => {
    // 593 listed grades 1–7 on an undated page and grades 8–12 for 2026/27; a search for
    // grade 1 showed no fee, because only the 2026/27 rows were looked at.
    const whole = row => row.category === 'tuition' && !isInstallmentPlan(row) && !isClosedGroupFee(row) &&
      [row.amount, row.amount_min, row.amount_max].some(value => value != null)
    const missing = []
    let checked = 0
    for (const school of (await allSchools()).filter(s => s.school_type !== 'state')) {
      for (const group of new Set((school.pricing || []).filter(whole).flatMap(row => [...rowAgeGroupKeys(row)]))) {
        checked += 1
        if (!statedTuition(school.pricing, { ageGroup: group })) missing.push(`${school.id}: ${group}`)
      }
    }
    assert.ok(checked >= MIN_WITH_DATA, `only ${checked} school ages with a tuition`)
    assert.deepEqual(missing, [], 'ages with a listed tuition but no headline fee')
  })
  test('yearly cost: an age with a headline fee gets its tuition in the cost table, and a yearly fee a total', async t => {
    const schools = (await allSchools()).filter(school => school.school_type !== 'state' && (school.pricing || []).length > 0)
    const results = []
    for (const group of ['first', 'preschool', 'grade_1_4', 'grade_5_7', 'grade_8_12']) {
      const stage = stageForAgeGroup(group)
      const taking = schools.filter(school => (school.locations || []).some(l => (l.age_groups || []).includes(group)))
      const priced = taking.filter(school => statedTuition(school.pricing, { ageGroup: group }))
      results.push({ persona: `${stage}: tuition line`, withData: priced.length, shown: priced.filter(s => yearCost(s.pricing, stage)?.tuition.options.length > 0).length })
      const yearly = priced.filter(school => statedTuition(school.pricing, { ageGroup: group }).period === 'yearly')
      // Kindergartens mostly price by the month, so too few have a yearly fee to measure.
      if (yearly.length >= MIN_WITH_DATA) {
        results.push({ persona: `${stage}: yearly total`, withData: yearly.length, shown: yearly.filter(s => yearCost(s.pricing, stage)?.required).length })
      }
    }
    assertCoverage(t, results)
  })

  test('free places: a search for a birth year this school year shows the places at most municipal kindergartens', async t => {
    const response = await fetchLive(`${API}/schools/free-places?country_code=bg&city=sofia`)
    // A PR that adds the endpoint runs this before its deploy (the path then reads as a school id).
    if (response.status === 404 || response.status === 422) return t.skip('the free places endpoint is not deployed yet')
    assert.ok(response.ok, `free places: HTTP ${response.status}`)
    const data = usableFreePlaces(response.json())
    // No snapshot from the last 48 hours: the capture is failing, which its own
    // `data-source` issue tracks, and the site hides free places by design until it
    // recovers. Failing here too would block every PR on an outage no PR can fix
    // (kg.sofia.bg blocking the runners, Dec 2026).
    if (!data) return t.skip('no free places snapshot from the last 48 hours: see the "Free places capture failing" issue')
    const now = new Date()
    const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1
    const kindergartens = (await allSchools()).filter(usesSofiaKindergartenSystem)
    const results = []
    for (let age = 1; age <= 6; age += 1) {
      const birthYear = startYear - age
      const group = kindergartenAgeGroup({ birthYear }, startYear)
      if (!KINDERGARTEN_GROUPS.includes(group)) continue
      const offering = kindergartens.filter(school => (school.locations || []).some(l => (l.age_groups || []).includes(group)))
      const shown = offering.filter(school => childFreePlaces(schoolFreePlaces(data, school.id), birthYear, startYear))
      results.push({ persona: `born ${birthYear} (${group}), start ${startYear}`, withData: offering.length, shown: shown.length })
    }
    assertCoverage(t, results)
  })
})
