import type { Page } from '@playwright/test'
import type { CreateSightingInput } from '../src/graphql/mutations'
import type {
  SightingClustersVariables,
  SightingFilter,
  SightingsQueryVariables,
} from '../src/graphql/queries'
import { mockSightings } from '../src/tests/mock-sightings'
import type { UfoSighting } from '../src/types/ufo-sighting'

// Apollo matches fragments on __typename, so the fake responses need it
// like the real backend sends it.
const sightingNodes = mockSightings.map((sighting) => ({
  __typename: 'Sighting',
  ...sighting,
}))

/**
 * The app asks for 10 sightings per page, which is nearly as many as there
 * are fixtures.
 * Smaller pages make "Load more" show up, as it does with the real data,
 * even after a search and a filter leave only a few matches.
 */
export const MOCK_PAGE_SIZE = 2

// MySQL's default InnoDB stopwords, which the backend's FULLTEXT search
// skips (see backend/src/db/sighting-sql.ts).
const STOPWORDS = new Set(
  'a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www'.split(
    ' ',
  ),
)

// The words of a text the way the FULLTEXT index sees them: whole words of
// at least 3 letters, without stopwords. "lights" is not "light".
function indexedWords(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return words.filter((word) => word.length >= 3 && !STOPWORDS.has(word))
}

// Same rule as the backend: the city or shape starts with the search, or
// the comments contain every word of it. Case is ignored.
function matchesSearch(sighting: UfoSighting, search: string) {
  const prefix = search.trim().toLowerCase()
  if (
    [sighting.city, sighting.shape].some((field) =>
      field?.toLowerCase().startsWith(prefix),
    )
  ) {
    return true
  }
  const words = indexedWords(search)
  const commentWords = indexedWords(sighting.comments ?? '')
  return words.length > 0 && words.every((word) => commentWords.includes(word))
}

// Same rules as the backend: shape and country match exactly, and the
// date range includes both days. Datetimes are ISO strings, so comparing
// the date part as text compares dates.
function matchesFilter(
  sighting: UfoSighting,
  filter: SightingFilter,
  omit?: 'shape' | 'country',
) {
  const date = sighting.datetime?.slice(0, 10)
  if (
    omit !== 'shape' &&
    filter.shape?.length &&
    (!sighting.shape || !filter.shape.includes(sighting.shape))
  ) {
    return false
  }
  if (
    omit !== 'country' &&
    filter.country?.length &&
    (!sighting.country || !filter.country.includes(sighting.country))
  ) {
    return false
  }
  if (filter.dateFrom && (!date || date < filter.dateFrom)) return false
  if (filter.dateTo && (!date || date > filter.dateTo)) return false
  const { bounds } = filter
  if (
    bounds &&
    (sighting.latitude === null ||
      sighting.longitude === null ||
      sighting.latitude < bounds.south ||
      sighting.latitude > bounds.north ||
      sighting.longitude < bounds.west ||
      sighting.longitude > bounds.east)
  ) {
    return false
  }
  return true
}

// Sorted and without duplicates, like the backend's shapes and countries.
function distinctValues(field: 'shape' | 'country') {
  const values = mockSightings.map((sighting) => sighting[field])
  return [...new Set(values.filter((value) => value !== null))].sort()
}

// Like the backend, sightings without the sorted field come last. The
// dates are ISO strings, so comparing them as text sorts by date.
function compareBy(
  field: 'datetime' | 'datePosted' | 'city' | 'shape',
  direction = 1,
) {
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
  POSTED_DESC: compareBy('datePosted', -1),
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
  let nextSightingId = nodes.length + 1
  const submittedIds = new Set<string>()
  // In the order they were saved, which the profile lists newest first.
  const favoriteIds = new Set<string>()
  const anonymousUser = {
    __typename: 'User',
    id: 'anonymous-user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const anonymousKey = 'e2e-anonymous-key'
  let userCreated = false

  // The maps and the list thumbnails all load tiles from tile.openstreetmap.org.
  await page.route(/tile\.openstreetmap\.org/, (route) => route.abort())

  await page.route('**/project2/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON() as {
      operationName: string
      variables: Record<string, unknown>
    }
    const authorized =
      userCreated &&
      route.request().headers().authorization === `Bearer ${anonymousKey}`
    const forCurrentUser = (node: (typeof nodes)[number]) => ({
      ...node,
      ownedByMe: authorized && submittedIds.has(node.id),
      favoritedByMe: authorized && favoriteIds.has(node.id),
    })
    // MOCK_PAGE_SIZE sightings after `after`, the id of the last sighting
    // on the previous page.
    const pageOf = (list: typeof nodes, after?: string | null) => {
      const start = after ? list.findIndex((node) => node.id === after) + 1 : 0
      const pageNodes = list.slice(start, start + MOCK_PAGE_SIZE)
      return {
        edges: pageNodes.map((node) => ({
          __typename: 'SightingEdge',
          cursor: node.id,
          node: forCurrentUser(node),
        })),
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: start + MOCK_PAGE_SIZE < list.length,
          endCursor: pageNodes.at(-1)?.id ?? null,
        },
      }
    }

    if (operationName === 'CreateAnonymousUser') {
      userCreated = true
      return route.fulfill({
        json: {
          data: {
            createAnonymousUser: {
              __typename: 'CreateAnonymousUserPayload',
              user: anonymousUser,
              key: anonymousKey,
            },
          },
        },
      })
    }

    if (operationName === 'Me') {
      return route.fulfill({
        json: { data: { me: authorized ? anonymousUser : null } },
      })
    }

    // Newest submitted first, paged like the search list.
    if (operationName === 'Profile') {
      const submitted = nodes
        .filter((node) => submittedIds.has(node.id))
        .reverse()
      return route.fulfill({
        json: {
          data: {
            me: authorized
              ? {
                  ...anonymousUser,
                  sightings: {
                    __typename: 'UserSightingConnection',
                    ...pageOf(submitted, variables.after as string | null),
                    totalCount: submitted.length,
                  },
                }
              : null,
          },
        },
      })
    }

    // Most recently saved first, paged like the profile's sightings.
    if (operationName === 'Favorites') {
      const saved = [...favoriteIds]
        .reverse()
        .map((id) => nodes.find((node) => node.id === id)!)
      return route.fulfill({
        json: {
          data: {
            me: authorized
              ? {
                  __typename: 'User',
                  id: anonymousUser.id,
                  favorites: {
                    __typename: 'UserSightingConnection',
                    ...pageOf(saved, variables.after as string | null),
                    totalCount: saved.length,
                  },
                }
              : null,
          },
        },
      })
    }

    // The filter counts are a query of their own, on the same field.
    if (operationName === 'Sightings' || operationName === 'FilterCounts') {
      const { search, filter, sort, after } =
        variables as SightingsQueryVariables
      const countOptions = (field: 'shape' | 'country') => {
        const counts = new Map<string, number>()
        for (const node of nodes) {
          if (search && !matchesSearch(node, search)) continue
          if (filter && !matchesFilter(node, filter, field)) continue
          const value = node[field]
          if (!value) continue
          counts.set(value, (counts.get(value) ?? 0) + 1)
        }
        return [...counts]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([value, count]) => ({ value, count }))
      }
      if (operationName === 'FilterCounts') {
        return route.fulfill({
          json: {
            data: {
              sightings: {
                __typename: 'SightingConnection',
                shapeCounts: countOptions('shape'),
                countryCounts: countOptions('country'),
              },
            },
          },
        })
      }
      const matches = nodes
        .filter((node) => !search || matchesSearch(node, search))
        .filter((node) => !filter || matchesFilter(node, filter))
        .sort(sorters[sort ?? 'DATE_DESC'])

      return route.fulfill({
        json: {
          data: {
            sightings: {
              __typename: 'SightingConnection',
              ...pageOf(matches, after),
              totalCount: matches.length,
              // The backend stops counting at 10,000, far more than the
              // fixtures, so the count is always exact here.
              totalCountCapped: false,
              // One misspelling the backend would correct, for the
              // "Did you mean …?" under the search box.
              suggestion:
                matches.length === 0 && search?.trim() === 'Roswll'
                  ? 'Roswell'
                  : null,
            },
          },
        },
      })
    }

    // A group for each sighting that has a position, which is enough to see
    // the map draw markers. The grouping itself is the backend's job.
    if (operationName === 'SightingClusters') {
      const { search, filter } = variables as Partial<SightingClustersVariables>
      return route.fulfill({
        json: {
          data: {
            sightingClusters: nodes
              .filter((node) => !search || matchesSearch(node, search))
              .filter((node) => !filter || matchesFilter(node, filter))
              .filter((node) => node.latitude !== null)
              .map((node) => ({
                __typename: 'SightingCluster',
                latitude: node.latitude,
                longitude: node.longitude,
                count: 1,
                sightingId: node.id,
                city: node.city,
                state: node.state,
                country: node.country,
                exact: true,
              })),
          },
        },
      })
    }

    // The search page's filter options and the submit form's shape list.
    if (operationName === 'FilterOptions') {
      return route.fulfill({
        json: {
          data: {
            shapes: distinctValues('shape'),
            countries: distinctValues('country'),
          },
        },
      })
    }
    // Like the backend: the oldest three on the date with a description.
    if (operationName === 'OnThisDay') {
      const { month, day } = variables as { month: number; day: number }
      const date = `-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const onDate = nodes
        .filter((node) => node.datetime?.slice(4, 10) === date)
        .sort(compareBy('datetime'))
      return route.fulfill({
        json: {
          data: {
            onThisDay: {
              __typename: 'OnThisDay',
              count: onDate.length,
              sightings: onDate
                .filter((node) => node.comments)
                .slice(0, 3)
                .map(forCurrentUser),
            },
          },
        },
      })
    }
    // Like the backend, which only knows the places that have sightings.
    if (operationName === 'PlaceSuggestion') {
      const corrected: Record<string, string> = { Trondhiem: 'Trondheim' }
      return route.fulfill({
        json: {
          data: {
            placeSuggestion: corrected[String(variables.search)] ?? null,
          },
        },
      })
    }
    if (operationName === 'Shapes') {
      return route.fulfill({
        json: { data: { shapes: distinctValues('shape') } },
      })
    }

    // The map's preview asks for fewer fields. Apollo only keeps the ones
    // the query asked for, so the same answer does for both.
    if (operationName === 'Sighting' || operationName === 'SightingPreview') {
      const sighting = nodes.find((s) => s.id === variables.id)
      return route.fulfill({
        json: {
          data: { sighting: sighting ? forCurrentUser(sighting) : null },
        },
      })
    }

    if (operationName === 'DeleteSighting') {
      const { id } = variables as { id: string }
      const index = nodes.findIndex((node) => node.id === id)
      if (!authorized || !submittedIds.has(id) || index < 0) {
        return route.fulfill({
          json: {
            errors: [
              { message: 'Forbidden', extensions: { code: 'FORBIDDEN' } },
            ],
          },
        })
      }
      nodes.splice(index, 1)
      submittedIds.delete(id)
      return route.fulfill({ json: { data: { deleteSighting: id } } })
    }

    if (operationName === 'UpdateSighting') {
      const { id, input } = variables as {
        id: string
        input: CreateSightingInput
      }
      const index = nodes.findIndex((node) => node.id === id)
      if (!authorized || !submittedIds.has(id) || index < 0) {
        return route.fulfill({
          json: {
            errors: [
              { message: 'Forbidden', extensions: { code: 'FORBIDDEN' } },
            ],
          },
        })
      }
      nodes[index] = {
        ...nodes[index],
        ...input,
        city: input.city.trim().toLowerCase(),
        comments: input.comments.trim(),
      }
      return route.fulfill({
        json: { data: { updateSighting: forCurrentUser(nodes[index]) } },
      })
    }

    if (
      operationName === 'FavoriteSighting' ||
      operationName === 'UnfavoriteSighting'
    ) {
      const { id } = variables as { id: string }
      const fail = (message: string, code: string) =>
        route.fulfill({
          json: { errors: [{ message, extensions: { code } }] },
        })
      if (!authorized) return fail('Key required', 'UNAUTHENTICATED')
      if (!nodes.some((node) => node.id === id)) {
        return fail('No such sighting', 'NOT_FOUND')
      }
      const saved = operationName === 'FavoriteSighting'
      if (saved) favoriteIds.add(id)
      else favoriteIds.delete(id)
      const result = { __typename: 'Sighting', id, favoritedByMe: saved }
      return route.fulfill({
        json: {
          data: saved
            ? { favoriteSighting: result }
            : { unfavoriteSighting: result },
        },
      })
    }

    // Accepts any input. Tests that need BAD_USER_INPUT use answerOnce.
    if (operationName === 'CreateSighting') {
      if (!authorized) {
        return route.fulfill({
          json: {
            errors: [
              {
                message: 'Key required',
                extensions: { code: 'UNAUTHENTICATED' },
              },
            ],
          },
        })
      }
      const { input } = variables as { input: CreateSightingInput }
      const created = {
        __typename: 'Sighting',
        ...input,
        id: `user-${nextSightingId++}`,
        datePosted: new Date().toISOString().slice(0, 10),
        userSubmitted: true,
        locationUncertain: false,
        ownedByMe: true,
        favoritedByMe: false,
      }
      nodes.push(created)
      submittedIds.add(created.id)
      return route.fulfill({ json: { data: { createSighting: created } } })
    }

    // Fail loudly, so a new query gets a mock instead of a silent hang.
    return route.fulfill({
      status: 500,
      json: { errors: [{ message: `No mock for ${operationName}` }] },
    })
  })
}

/**
 * Answers the next `operationName` request with `response` instead of the
 * mock, for error tests. Other operations, and later requests for the same
 * one, still reach mockGraphql, so a retry works. Matching on the name
 * keeps a query the page happens to send meanwhile, such as the filter
 * options, from taking the error instead.
 */
export async function answerOnce(
  page: Page,
  operationName: string,
  response: { status?: number; json: unknown },
) {
  let answered = false
  // Routes added later run first, so this runs before mockGraphql's.
  await page.route('**/project2/graphql', (route) => {
    const request = route.request().postDataJSON() as { operationName: string }
    if (answered || request.operationName !== operationName) {
      return route.fallback()
    }
    answered = true
    return route.fulfill(response)
  })
}
