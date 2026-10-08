import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import BackendStatus from '../components/BackendStatus'
import { HEALTH_QUERY } from '../graphql/queries'

// MockedProvider stands in for ApolloProvider and answers queries from the
// mocks below, so these tests never need a running backend.
function renderWithMocks(mocks: MockedProviderProps['mocks']) {
  return render(
    <MockedProvider mocks={mocks}>
      <BackendStatus />
    </MockedProvider>,
  )
}

describe('BackendStatus', () => {
  it('shows that it is checking while the query is in flight', () => {
    renderWithMocks([
      { request: { query: HEALTH_QUERY }, result: { data: { health: 'ok' } } },
    ])

    expect(screen.getByText('Backend: checking…')).toBeInTheDocument()
  })

  it('is a status region so screen readers announce changes', () => {
    renderWithMocks([
      { request: { query: HEALTH_QUERY }, result: { data: { health: 'ok' } } },
    ])

    expect(screen.getByRole('status')).toHaveTextContent('Backend: checking…')
  })

  it('shows connected when the backend answers ok', async () => {
    renderWithMocks([
      { request: { query: HEALTH_QUERY }, result: { data: { health: 'ok' } } },
    ])

    expect(await screen.findByText('Backend: connected')).toBeInTheDocument()
  })

  it('shows unavailable when the request fails', async () => {
    renderWithMocks([
      { request: { query: HEALTH_QUERY }, error: new Error('Network error') },
    ])

    expect(await screen.findByText('Backend: unavailable')).toBeInTheDocument()
  })
})
