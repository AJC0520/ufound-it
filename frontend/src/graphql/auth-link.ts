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
 *
 * Some privacy settings block storage, and then every call throws. The auth
 * link reads the key on every request, so an uncaught error would break all
 * of them, even a plain search. Without storage the browser just has no
 * key: searching works, and canStoreAuthKey() tells the pages that saving a
 * favorite or a report can't.
 */
export const localStorageAuthStorage: AuthStorage = {
  getKey() {
    try {
      return window.localStorage.getItem(STORAGE_KEY)
    } catch {
      return null
    }
  },
  setKey(key: string) {
    try {
      window.localStorage.setItem(STORAGE_KEY, key)
    } catch {
      // Not saved, so the next request goes without a key.
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Nothing can be stored, so there is nothing to remove.
    }
  },
}

/**
 * Whether a key can be stored in this browser. A new user's key that can't
 * be stored is lost at once, so the user would be made for nothing and the
 * next request would be turned down anyway.
 */
export function canStoreAuthKey() {
  try {
    const probe = `${STORAGE_KEY}_probe`
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return true
  } catch {
    return false
  }
}

/**
 * Thrown instead of making a user when canStoreAuthKey() is false, so pages
 * can tell the user to allow storage rather than to try again.
 */
export class StorageBlockedError extends Error {
  constructor() {
    super('The browser blocks storage, so a user key cannot be kept.')
    this.name = 'StorageBlockedError'
  }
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
