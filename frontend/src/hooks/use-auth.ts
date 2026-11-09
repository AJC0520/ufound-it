import { useMutation, useQuery } from '@apollo/client/react'
import { CREATE_ANONYMOUS_USER_MUTATION } from '../graphql/mutations'
import { ME_QUERY } from '../graphql/queries'
import {
  clearAuthKey,
  localStorageAuthStorage,
  storeAuthKey,
} from '../graphql/auth-link'
import type { CreateAnonymousUserPayload } from '../graphql/auth-link'

let pendingUser: Promise<CreateAnonymousUserPayload | null> | undefined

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
      onCompleted: (result) => {
        const key = result?.createAnonymousUser.key
        if (key) storeAuthKey(key)
      },
    },
  )

  async function create() {
    const result = await createUser()
    return result.data?.createAnonymousUser ?? null
  }

  return {
    createUser: create,
    ensureUser: async () => {
      if (localStorageAuthStorage.getKey()) return null
      pendingUser ??= create().finally(() => {
        pendingUser = undefined
      })
      return pendingUser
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
