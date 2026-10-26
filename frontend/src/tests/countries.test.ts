import { describe, expect, it } from 'vitest'
import {
  countries,
  countryCodeFromName,
  countryNameFromCode,
} from '../utils/countries'

describe('countries', () => {
  it('names every country and lists each name once', () => {
    expect(countries).toHaveLength(249)
    // Intl falls back to the code itself when it has no name for it.
    for (const { code, name } of countries) {
      expect(name.toLowerCase()).not.toBe(code)
    }
    const names = countries.map(({ name }) => name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('is sorted by name', () => {
    const names = countries.map(({ name }) => name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
  })
})

describe('countryCodeFromName', () => {
  it('returns the lowercase code for a country name', () => {
    expect(countryCodeFromName('Norway')).toBe('no')
    expect(countryCodeFromName('United Kingdom')).toBe('gb')
  })

  it('ignores case, accents and surrounding spaces', () => {
    expect(countryCodeFromName('  norway ')).toBe('no')
    expect(countryCodeFromName('curacao')).toBe('cw')
  })

  it('returns null for text that is not a country', () => {
    expect(countryCodeFromName('Nor')).toBeNull()
    expect(countryCodeFromName('no')).toBeNull()
    expect(countryCodeFromName('')).toBeNull()
  })
})

describe('countryNameFromCode', () => {
  it('returns the name for a code in either case', () => {
    expect(countryNameFromCode('no')).toBe('Norway')
    expect(countryNameFromCode('US')).toBe('United States')
  })

  it('returns null for a code that is not a country', () => {
    expect(countryNameFromCode('eu')).toBeNull()
  })
})
