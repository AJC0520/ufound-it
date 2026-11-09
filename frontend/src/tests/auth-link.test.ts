import { test } from 'vitest'
import { expect } from 'vitest'
import { ApolloLink, gql, Observable } from '@apollo/client'
import {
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
