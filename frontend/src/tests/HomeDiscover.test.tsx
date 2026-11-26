import { MockedProvider } from '@apollo/client/testing/react'
import { render, screen } from '@testing-library/react'
import { GraphQLError } from 'graphql'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HomeDiscover from '../components/HomeDiscover'
import { createCache } from '../graphql/client'
import { ON_THIS_DAY_QUERY } from '../graphql/queries'
import { mockSightings } from './mock-sightings'

// 10 October, the date of the first two fixtures.
const TODAY = new Date('2026-10-10T12:00:00')
const request = { query: ON_THIS_DAY_QUERY, variables: { month: 10, day: 10 } }
const sightings = mockSightings
  .slice(0, 2)
  .map((sighting) => ({ ...sighting, __typename: 'Sighting' }))
const found = {
  data: { onThisDay: { __typename: 'OnThisDay', count: 2, sightings } },
}

function renderDiscover(result: { data?: unknown; errors?: GraphQLError[] }) {
  render(
    <MockedProvider mocks={[{ request, result }]} cache={createCache()}>
      <MemoryRouter>
        <HomeDiscover />
      </MemoryRouter>
    </MockedProvider>,
  )
}

// Stands in for the screen width. jsdom has no matchMedia of its own.
function setWide(wide: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TODAY)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

for (const wide of [false, true]) {
  describe(`HomeDiscover on a ${wide ? 'wide screen' : 'phone'}`, () => {
    beforeEach(() => setWide(wide))

    it('shows the sightings from this date at once', async () => {
      renderDiscover(found)

      expect(
        screen.getByRole('heading', {
          level: 2,
          name: 'On this day, October 10',
        }),
      ).toBeInTheDocument()
      expect(
        await screen.findByText('2 sightings reported on this date.'),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('link', { name: 'San Marcos, TX, United States' }),
      ).toHaveAttribute('href', '/sightings/1')
      expect(screen.getAllByRole('listitem')).toHaveLength(2)
    })

    it(`${wide ? 'shows' : 'leaves out'} the descriptions`, async () => {
      renderDiscover(found)
      await screen.findByText('2 sightings reported on this date.')

      const description = screen.queryByText(/after a Boy Scout meeting/)
      if (wide) expect(description).toBeInTheDocument()
      else expect(description).not.toBeInTheDocument()
    })

    it('shows nothing when the request fails', async () => {
      renderDiscover({ errors: [new GraphQLError('Down')] })

      await vi.waitFor(() =>
        expect(screen.queryByRole('heading')).not.toBeInTheDocument(),
      )
    })
  })
}

describe('HomeDiscover while loading', () => {
  it('holds the place of three cards on a phone, hidden from screen readers', async () => {
    setWide(false)
    renderDiscover(found)

    const list = screen.getByRole('list', { busy: true })
    expect(list.querySelectorAll('li')).toHaveLength(3)
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)

    await screen.findByText('2 sightings reported on this date.')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(list.querySelectorAll('li')).toHaveLength(2)
  })
})
