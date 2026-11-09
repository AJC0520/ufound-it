import { ApolloLink } from '@apollo/client'

const STORAGE_KEY = 'auth_key'

/**
 * Storage for the authentication key.
 * Abstracted for easier testing (can be mocked).
 */
export interface AuthStorage {
  getKey(): string | null
  setKey(key: string): void
  clear(): void
}

/**
 * Default implementation using localStorage.
 */
export const localStorageAuthStorage: AuthStorage = {
  getKey() {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(STORAGE_KEY)
      : null
  },
  setKey(key: string) {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, key)
    }
  },
  clear() {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  },
}

/**
 * Create an Apollo Link that automatically adds the Authorization header
 * if a key is stored in the auth storage.
 */
export function createAuthLink(storage: AuthStorage = localStorageAuthStorage) {
  return new ApolloLink((operation, forward) => {
    const key = storage.getKey()
    if (key) {
      operation.setContext(({ headers }) => ({
        headers: {
          ...headers,
          authorization: `Bearer ${key}`,
        },
      }))
    }

    return forward(operation)
  })
}

/**
 * Mutation payload type returned by createAnonymousUser.
 */
export interface CreateAnonymousUserPayload {
  user: {
    id: string
    username: string
    email: string | null
    createdAt: string
  }
  key: string
}

/**
 * Store the key returned from createAnonymousUser mutation.
 */
export function storeAuthKey(
  key: string,
  storage: AuthStorage = localStorageAuthStorage,
) {
  storage.setKey(key)
}

/**
 * Clear the stored key.
 */
export function clearAuthKey(storage: AuthStorage = localStorageAuthStorage) {
  storage.clear()
}
