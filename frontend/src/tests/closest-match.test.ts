import { describe, expect, it } from 'vitest'
import { closestMatch, editDistance } from '../utils/closest-match'

describe('editDistance', () => {
  it('counts added, removed, changed and swapped letters once each', () => {
    expect(editDistance('norway', 'norway')).toBe(0)
    expect(editDistance('norwy', 'norway')).toBe(1)
    expect(editDistance('norwayy', 'norway')).toBe(1)
    expect(editDistance('narway', 'norway')).toBe(1)
    expect(editDistance('nroway', 'norway')).toBe(1)
  })
})

describe('closestMatch', () => {
  const countries = ['Germany', 'Norway', 'Sweden', 'United States']

  it('finds the closest name, ignoring case and spaces', () => {
    expect(closestMatch(' NROWAY ', countries)).toBe('Norway')
    expect(closestMatch('untied states', countries)).toBe('United States')
    expect(closestMatch('germny', countries)).toBe('Germany')
  })

  it('matches the start of any word, for partly typed names', () => {
    expect(closestMatch('untied', countries)).toBe('United States')
    expect(closestMatch('staets', countries)).toBe('United States')
    expect(closestMatch('norwya', countries)).toBe('Norway')
  })

  it('allows one typo in short text and two in longer', () => {
    expect(closestMatch('swedn', countries)).toBe('Sweden')
    expect(closestMatch('swdn', countries)).toBeNull()
    expect(closestMatch('nrwyy', countries)).toBeNull()
  })

  it('does not guess from fewer than four letters', () => {
    expect(closestMatch('nor', countries)).toBeNull()
  })

  it('takes the first of equally close names', () => {
    expect(closestMatch('aaaa', ['aaab', 'aaac'])).toBe('aaab')
    expect(closestMatch('aaaa', ['aaac', 'aaab'])).toBe('aaac')
  })

  it('returns null when nothing is close', () => {
    expect(closestMatch('xyzzyq', countries)).toBeNull()
  })
})
