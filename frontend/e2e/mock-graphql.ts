import type { Page } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'

// Apollo matches fragments on __typename, so the fake responses need it
// like the real backend sends it.
const sightingNodes = mockSightings.map((sighting) => ({
  __typename: 'Sighting',
  ...sighting,
}))

/**
 * Answers the app's GraphQL requests with the same fixtures the component
 * tests use, so e2e runs need no backend or database and always see the
 * same data. Map tiles are blocked too, so tests also run offline.
 */
export async function mockGraphql(page: Page) {
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort())

  await page.route('**/project2/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON() as {
      operationName: string
      variables: Record<string, unknown>
    }

    if (operationName === 'Sightings') {
      return route.fulfill({
        json: {
          data: {
            sightings: {
              __typename: 'SightingConnection',
              edges: sightingNodes.map((node) => ({
                __typename: 'SightingEdge',
                cursor: node.id,
                node,
              })),
              pageInfo: {
                __typename: 'PageInfo',
                hasNextPage: false,
                endCursor: sightingNodes.at(-1)?.id ?? null,
              },
              totalCount: sightingNodes.length,
            },
          },
        },
      })
    }

    if (operationName === 'Sighting') {
      const sighting = sightingNodes.find((s) => s.id === variables.id)
      return route.fulfill({ json: { data: { sighting: sighting ?? null } } })
    }

    // Fail loudly, so a new query gets a mock instead of a silent hang.
    return route.fulfill({
      status: 500,
      json: { errors: [{ message: `No mock for ${operationName}` }] },
    })
  })
}
