import type { Page } from '@playwright/test'
import type { CreateSightingInput } from '../src/graphql/mutations'
import type { SightingsQueryVariables } from '../src/graphql/queries'
import { mockSightings } from '../src/tests/mock-sightings'
import type { UfoSighting } from '../src/types/ufo-sighting'

// Apollo matches fragments on __typename, so the fake responses need it
// like the real backend sends it.
const sightingNodes = mockSightings.map((sighting) => ({
  __typename: 'Sighting',
  ...sighting,
}))

/**
 * The app asks for 20 sightings per page, more than there are fixtures.
 * Smaller pages make "Load more" show up, as it does with the real data.
 */
export const MOCK_PAGE_SIZE = 5

// Same rule as the backend: a case-insensitive match on city, shape or
// comments.
function matchesSearch(sighting: UfoSighting, search: string) {
  const term = search.trim().toLowerCase()
  return [sighting.city, sighting.shape, sighting.comments].some((field) =>
    field?.toLowerCase().includes(term),
  )
}

// Like the backend, sightings without the sorted field come last. The
// datetimes are ISO strings, so comparing them as text sorts by date.
function compareBy(field: 'datetime' | 'city' | 'shape', direction = 1) {
  return (a: UfoSighting, b: UfoSighting) => {
    const first = a[field]
    const second = b[field]
    if (!first || !second) return Number(!first) - Number(!second)
    return first.localeCompare(second) * direction
  }
}

const sorters = {
  DATE_DESC: compareBy('datetime', -1),
  DATE_ASC: compareBy('datetime'),
  CITY_ASC: compareBy('city'),
  SHAPE_ASC: compareBy('shape'),
}

/**
 * Answers the app's GraphQL requests with the same fixtures the component
 * tests use, so e2e runs need no backend or database and always see the
 * same data. Search, sort and paging behave like the backend, with
 * MOCK_PAGE_SIZE sightings per page. Created sightings are kept for the
 * rest of the test, so they can be opened afterwards. Map tiles are
 * blocked too, so tests also run offline.
 */
export async function mockGraphql(page: Page) {
  // A copy per test, so one test's new sightings don't show up in another.
  const nodes = [...sightingNodes]

  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())

  await page.route('**/project2/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON() as {
      operationName: string
      variables: Record<string, unknown>
    }

    if (operationName === 'Sightings') {
      const { search, sort, after } = variables as SightingsQueryVariables
      const matches = nodes
        .filter((node) => !search || matchesSearch(node, search))
        .sort(sorters[sort ?? 'DATE_DESC'])

      // The cursor is the id of the last sighting on the previous page.
      const start = after
        ? matches.findIndex((node) => node.id === after) + 1
        : 0
      const pageNodes = matches.slice(start, start + MOCK_PAGE_SIZE)

      return route.fulfill({
        json: {
          data: {
            sightings: {
              __typename: 'SightingConnection',
              edges: pageNodes.map((node) => ({
                __typename: 'SightingEdge',
                cursor: node.id,
                node,
              })),
              pageInfo: {
                __typename: 'PageInfo',
                hasNextPage: start + MOCK_PAGE_SIZE < matches.length,
                endCursor: pageNodes.at(-1)?.id ?? null,
              },
              totalCount: matches.length,
            },
          },
        },
      })
    }

    if (operationName === 'Sighting') {
      const sighting = nodes.find((s) => s.id === variables.id)
      return route.fulfill({ json: { data: { sighting: sighting ?? null } } })
    }

    // Accepts any input. Tests that need BAD_USER_INPUT add their own route.
    if (operationName === 'CreateSighting') {
      const { input } = variables as { input: CreateSightingInput }
      const created = {
        __typename: 'Sighting',
        ...input,
        id: `user-${nodes.length + 1}`,
        datePosted: new Date().toISOString().slice(0, 10),
        userSubmitted: true,
      }
      nodes.push(created)
      return route.fulfill({ json: { data: { createSighting: created } } })
    }

    // Fail loudly, so a new query gets a mock instead of a silent hang.
    return route.fulfill({
      status: 500,
      json: { errors: [{ message: `No mock for ${operationName}` }] },
    })
  })
}
