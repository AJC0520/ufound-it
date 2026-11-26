import { expect, test, vi } from 'vitest'
import { ApolloLink, gql, Observable } from '@apollo/client'
import {
  canStoreAuthKey,
  createAuthLink,
  localStorageAuthStorage,
  type AuthStorage,
} from '../graphql/auth-link'

test('auth link reads the current key and preserves existing headers', async () => {
  let key: string | null = null
  const storage: AuthStorage = {
    getKey: () => key,
    setKey: (value) => {
      key = value
    },
    clear: () => {
      key = null
    },
  }
  const headers: Record<string, string>[] = []
  const link = ApolloLink.from([
    createAuthLink(storage),
    new ApolloLink((operation) => {
      headers.push(operation.getContext().headers)
      return new Observable((observer) => {
        observer.next({ data: { health: 'ok' } })
        observer.complete()
      })
    }),
  ])
  const request = () =>
    new Promise<void>((resolve, reject) => {
      ApolloLink.execute(
        link,
        {
          query: gql`
            query {
              health
            }
          `,
          context: { headers: { 'x-request-id': '123' } },
        },
        { client: {} as never },
      ).subscribe({ complete: resolve, error: reject })
    })

  await request()
  storage.setKey('first-key')
  await request()
  storage.setKey('second-key')
  await request()
  storage.clear()
  await request()
  expect(headers).toEqual([
    { 'x-request-id': '123' },
    { 'x-request-id': '123', authorization: 'Bearer first-key' },
    { 'x-request-id': '123', authorization: 'Bearer second-key' },
    { 'x-request-id': '123' },
  ])
})

test('localStorageAuthStorage.getKey() returns null when no key is stored', () => {
  if (typeof window === 'undefined') {
    // Skip in Node.js environment
    return
  }
  window.localStorage.removeItem('auth_key')
  expect(localStorageAuthStorage.getKey()).toBeNull()
})

test('localStorageAuthStorage.setKey() stores and retrieves a key', () => {
  if (typeof window === 'undefined') {
    // Skip in Node.js environment
    return
  }
  const testKey = 'test-key-abcdef'
  localStorageAuthStorage.setKey(testKey)
  expect(localStorageAuthStorage.getKey()).toBe(testKey)
})

test('localStorageAuthStorage.clear() removes the stored key', () => {
  if (typeof window === 'undefined') {
    // Skip in Node.js environment
    return
  }
  localStorageAuthStorage.setKey('test-key')
  localStorageAuthStorage.clear()
  expect(localStorageAuthStorage.getKey()).toBeNull()
})

test('localStorageAuthStorage works without a key when storage throws', () => {
  // Some privacy settings make every storage call throw.
  const blocked = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  const spies = [
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked),
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked),
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked),
  ]
  try {
    expect(() => localStorageAuthStorage.setKey('test-key')).not.toThrow()
    expect(localStorageAuthStorage.getKey()).toBeNull()
    expect(() => localStorageAuthStorage.clear()).not.toThrow()
    expect(canStoreAuthKey()).toBe(false)
  } finally {
    spies.forEach((spy) => spy.mockRestore())
  }
})

test('auth link sends requests without a key when storage throws', async () => {
  const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })
  try {
    const link = ApolloLink.from([
      createAuthLink(),
      new ApolloLink(
        (operation) =>
          new Observable((observer) => {
            observer.next({ data: { headers: operation.getContext().headers } })
            observer.complete()
          }),
      ),
    ])
    const result = await new Promise((resolve, reject) => {
      ApolloLink.execute(
        link,
        {
          query: gql`
            query {
              health
            }
          `,
        },
        { client: {} as never },
      ).subscribe({ next: resolve, error: reject })
    })
    expect(result).toEqual({ data: { headers: undefined } })
  } finally {
    spy.mockRestore()
  }
})

test('canStoreAuthKey() is true where storage works, and leaves nothing behind', () => {
  const before = window.localStorage.length
  expect(canStoreAuthKey()).toBe(true)
  expect(window.localStorage.length).toBe(before)
})
