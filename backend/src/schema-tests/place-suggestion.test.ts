import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { calls, fakeDatabase, resetBetweenTests, run } from './helpers.ts'

resetBetweenTests()

const PLACE_SUGGESTION = `
  query ($search: String!) {
    placeSuggestion(search: $search)
  }`

async function suggest(search: string) {
  fakeDatabase([])
  const data = await run(PLACE_SUGGESTION, { search })
  return data.placeSuggestion as string | null
}

describe('placeSuggestion', () => {
  for (const [search, suggestion] of [
    // The places in the fake database are Oslo, New York City, St. Louis
    // and Peterborough, London and Kyiv.
    ['Olso', 'Oslo'],
    ['osllo', 'oslo'],
    ['New Yrok', 'New York'],
    // Only the misspelled word changes, the rest stays as typed.
    ['Osllo, Norwya', 'Oslo, Norway'],
    ['St. Luois', 'St. Louis'],
    // Everyday country names are known words too.
    ['Englnd', 'England'],
  ] as const) {
    it(`suggests "${suggestion}" for "${search}"`, async () => {
      assert.equal(await suggest(search), suggestion)
    })
  }

  for (const search of ['Oslo', 'Norway', 'Trondheim', 'osl', '']) {
    it(`suggests nothing for "${search}"`, async () => {
      assert.equal(await suggest(search), null)
    })
  }

  it('never suggests a shape, since it searches for places', async () => {
    // "fireball" and "light" are shapes in the fake database.
    assert.equal(await suggest('firebal'), null)
    assert.equal(await suggest('lihgt'), null)
  })

  it('ignores text too long to be a place name', async () => {
    assert.equal(await suggest(`Osllo ${'x'.repeat(100)}`), null)
  })

  it('only reads the places it already keeps, not the sightings', async () => {
    await suggest('Osllo')
    assert.deepEqual(calls, [])
  })
})
