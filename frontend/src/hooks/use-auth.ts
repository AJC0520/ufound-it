import { useMutation, useQuery } from '@apollo/client/react'
import { CREATE_ANONYMOUS_USER_MUTATION } from '../graphql/mutations'
import { ME_QUERY } from '../graphql/queries'
import { storeAuthKey, clearAuthKey } from '../graphql/auth-link'

/**
 * Hook to get the current authenticated user.
 * Returns null if not authenticated.
 */
export function useCurrentUser() {
  const { data, loading, error } = useQuery(ME_QUERY, {
    // Don't cache this query to ensure we always get the current user
    fetchPolicy: 'network-only',
  })

  return {
    user: data?.me ?? null,
    loading,
    error,
  }
}

/**
 * Hook to create an anonymous user.
 * Automatically stores the key in localStorage on success.
 */
export function useCreateAnonymousUser() {
  const [createUser, { loading, error, data }] = useMutation(
    CREATE_ANONYMOUS_USER_MUTATION,
    {
      onCompleted: (result: typeof data) => {
        const key = result?.createAnonymousUser.key
        if (key) storeAuthKey(key)
      },
    },
  )

  return {
    createUser: async () => {
      const result = await createUser()
      return result.data?.createAnonymousUser ?? null
    },
    loading,
    error,
    payload: data?.createAnonymousUser ?? null,
  }
}

/**
 * Hook to log out (clear the stored auth key).
 */
export function useLogout() {
  return () => {
    clearAuthKey()
    // Optionally reset Apollo cache here if needed
  }
}
