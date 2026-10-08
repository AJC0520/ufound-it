import { gql, type TypedDocumentNode } from '@apollo/client'

interface HealthQueryData {
  health: string
}

/**
 * Asks the backend's placeholder health field, to check that the frontend
 * can reach it. The type parameters let useQuery know the shape of `data`.
 */
export const HEALTH_QUERY: TypedDocumentNode<HealthQueryData> = gql`
  query Health {
    health
  }
`
