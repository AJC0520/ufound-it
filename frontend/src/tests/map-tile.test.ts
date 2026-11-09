import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefersLessData, tilesAround } from '../utils/map-tile'

const urls = (tiles: { url: string }[]) =>
  tiles.map((tile) => tile.url.replace('https://tile.openstreetmap.org/', ''))

describe('tilesAround', () => {
  it('finds the tiles around a position, and where each goes in the window', () => {
    // Houston is in tile 7/30/52, 23 px from its left edge and 232 px from
    // its top, which is near the corner shared with three other tiles. A
    // 128 px window around it is cut from all four.
    const tiles = tilesAround(29.76, -95.37, 7, 128)

    expect(urls(tiles).sort()).toEqual([
      '7/29/52.png',
      '7/29/53.png',
      '7/30/52.png',
      '7/30/53.png',
    ])
    // The window's centre is 64 px in, so tile 30/52 starts 64 - 23 = 41 px
    // to the right of the window's edge and 64 - 232 = -168 px down.
    const own = tiles.find((tile) => tile.url.endsWith('/7/30/52.png'))!
    expect(own.left).toBeCloseTo(41, 0)
    expect(own.top).toBeCloseTo(-168, 0)
    // Its neighbours are exactly one tile away.
    const left = tiles.find((tile) => tile.url.endsWith('/7/29/52.png'))!
    const below = tiles.find((tile) => tile.url.endsWith('/7/30/53.png'))!
    expect(own.left - left.left).toBe(256)
    expect(below.top - own.top).toBe(256)
  })

  it('uses just one tile when the window is inside one', () => {
    // At zoom 0 the world is one tile, and (0, 0) is its middle.
    const tiles = tilesAround(0, 0, 0, 128)

    expect(tiles).toEqual([
      { url: 'https://tile.openstreetmap.org/0/0/0.png', left: -64, top: -64 },
    ])
  })

  it('uses all four tiles when the position is where they meet', () => {
    // At zoom 1 the world is 2 x 2 tiles, and (0, 0) is where they meet.
    const tiles = tilesAround(0, 0, 1, 128)

    expect(urls(tiles).sort()).toEqual([
      '1/0/0.png',
      '1/0/1.png',
      '1/1/0.png',
      '1/1/1.png',
    ])
    expect(tiles.map((tile) => [tile.left, tile.top]).sort()).toEqual([
      [-192, -192],
      [-192, 64],
      [64, -192],
      [64, 64],
    ])
  })

  it('does not fetch a tile that would show nothing', () => {
    // A window exactly as big as the one tile of zoom 0 ends right on its
    // edge, and the next tile over would only be touching it.
    expect(tilesAround(0, 0, 0, 256)).toHaveLength(1)
  })

  it('continues on the other side of the date line', () => {
    // 180 and -180 degrees are the same place, and the window shows both
    // sides of it.
    const east = urls(tilesAround(10, 180, 2, 128)).sort()
    const west = urls(tilesAround(10, -180, 2, 128)).sort()

    expect(east).toEqual(west)
    expect(east.some((url) => url.startsWith('2/0/'))).toBe(true)
    expect(east.some((url) => url.startsWith('2/3/'))).toBe(true)
  })

  it('has no tiles past the poles', () => {
    const north = urls(tilesAround(90, 0, 3, 128))
    const south = urls(tilesAround(-90, 0, 3, 128))

    expect(north.every((url) => url.endsWith('/0.png'))).toBe(true)
    expect(south.every((url) => url.endsWith('/7.png'))).toBe(true)
  })

  it('always names tiles that exist, one for each place in the window, in whole pixels', () => {
    for (const zoom of [0, 2, 5, 7]) {
      const columns = 2 ** zoom
      for (const size of [96, 128, 256]) {
        for (let latitude = -90; latitude <= 90; latitude += 15) {
          for (let longitude = -180; longitude <= 180; longitude += 30) {
            const tiles = tilesAround(latitude, longitude, zoom, size)

            expect(tiles.length).toBeGreaterThanOrEqual(1)
            expect(tiles.length).toBeLessThanOrEqual(4)
            // Each place in the window has one tile. (At zoom 0 the world
            // repeats sideways, so one tile can be in the window twice.)
            expect(
              new Set(tiles.map((tile) => `${tile.left},${tile.top}`)).size,
            ).toBe(tiles.length)
            for (const tile of tiles) {
              const [, z, x, y] = tile.url
                .match(/\/(\d+)\/(\d+)\/(\d+)\.png$/)!
                .map(Number)
              expect(z).toBe(zoom)
              expect(x).toBeLessThan(columns)
              expect(y).toBeLessThan(columns)
              expect(Number.isInteger(tile.left)).toBe(true)
              expect(Number.isInteger(tile.top)).toBe(true)
              // Every tile reaches into the window.
              expect(tile.left).toBeLessThan(size)
              expect(tile.left).toBeGreaterThan(-256)
            }
          }
        }
      }
    }
  })

  it('needs more tiles the bigger the window is', () => {
    const average = (width: number, height: number) => {
      let total = 0
      let count = 0
      for (let latitude = -60; latitude <= 60; latitude += 1.3) {
        for (let longitude = -170; longitude <= 170; longitude += 2.7) {
          total += tilesAround(latitude, longitude, 5, width, height).length
          count += 1
        }
      }
      return total / count
    }

    expect(average(128, 128)).toBeCloseTo(2.25, 0)
    // The window of the thumbnails in the list.
    expect(average(240, 180)).toBeCloseTo(3.3, 0)
    expect(average(96, 96)).toBeLessThan(average(128, 128))
    expect(average(128, 128)).toBeLessThan(average(240, 180))
    expect(average(256, 256)).toBeCloseTo(4, 1)
  })

  it('puts the position in the centre of a window that is wider than it is high', () => {
    // At zoom 1 the world is 2 x 2 tiles, and (0, 0) is where they meet. A
    // window of 200 x 100 around it covers 100 px either side of the meeting
    // point and 50 px above and below it.
    const tiles = tilesAround(0, 0, 1, 200, 100)

    expect(tiles.map((tile) => [tile.left, tile.top]).sort()).toEqual([
      [-156, -206],
      [-156, 50],
      [100, -206],
      [100, 50],
    ])
  })
})

describe('prefersLessData', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is false where the browser can not tell', () => {
    expect(prefersLessData()).toBe(false)
  })

  it('follows the data saver setting', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    expect(prefersLessData()).toBe(true)

    vi.stubGlobal('navigator', { connection: { saveData: false } })
    expect(prefersLessData()).toBe(false)
  })
})
