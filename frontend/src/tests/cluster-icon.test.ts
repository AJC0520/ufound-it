import { describe, expect, it } from 'vitest'
import type { SightingCluster } from '../graphql/queries'
import {
  areaAround,
  clusterIcon,
  clusterKey,
  escapeHtml,
  formatCount,
} from '../utils/cluster-icon'

const cluster: SightingCluster = {
  latitude: 41.88,
  longitude: -87.63,
  count: 398,
  sightingId: '1',
  city: 'Chicago',
  state: 'il',
  country: 'us',
  exact: false,
}

describe('formatCount', () => {
  it('writes counts under a thousand in full', () => {
    expect(formatCount(1)).toBe('1')
    expect(formatCount(999)).toBe('999')
  })

  it('shortens thousands, with one decimal under ten thousand', () => {
    expect(formatCount(1000)).toBe('1k')
    expect(formatCount(1250)).toBe('1.3k')
    expect(formatCount(12_400)).toBe('12k')
  })
})

describe('escapeHtml', () => {
  it('escapes the characters that could start markup', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    )
  })
})

describe('clusterIcon', () => {
  it('shows the count of a group, and nothing for a single sighting', () => {
    expect(clusterIcon({ count: 1500 }).options.html).toBe('1.5k')
    expect(clusterIcon({ count: 1 }).options.html).toBe('')
  })

  it('names each look in its class, not by colour alone', () => {
    expect(clusterIcon({ count: 1 }).options.className).toBe(
      'cluster-marker cluster-marker--single',
    )
    expect(
      clusterIcon({ count: 5, stacked: true, highlighted: true }).options
        .className,
    ).toBe('cluster-marker cluster-marker--stack cluster-marker--highlighted')
  })

  it('grows with the count, and when highlighted', () => {
    const size = (icon: ReturnType<typeof clusterIcon>) =>
      (icon.options.iconSize as [number, number])[0]
    expect(size(clusterIcon({ count: 1000 }))).toBeGreaterThan(
      size(clusterIcon({ count: 10 })),
    )
    expect(size(clusterIcon({ count: 10, highlighted: true }))).toBeGreaterThan(
      size(clusterIcon({ count: 10 })),
    )
  })

  it('escapes the place in the tag, since place names come from reports', () => {
    const html = clusterIcon({ count: 3, tag: '<b>Oslo</b>' }).options.html
    expect(html).toContain('&lt;b&gt;Oslo&lt;/b&gt; · 3')
    expect(html).not.toContain('<b>')
  })
})

describe('clusterKey', () => {
  it('differs when the position or the count does', () => {
    expect(clusterKey(cluster)).toBe(clusterKey({ ...cluster }))
    expect(clusterKey(cluster)).not.toBe(clusterKey({ ...cluster, count: 399 }))
    expect(clusterKey(cluster)).not.toBe(
      clusterKey({ ...cluster, latitude: 41.89 }),
    )
  })
})

describe('areaAround', () => {
  it('is a small area centred on the group', () => {
    expect(areaAround(cluster)).toEqual({
      south: 41.8795,
      west: -87.6305,
      north: 41.8805,
      east: -87.6295,
    })
  })
})
