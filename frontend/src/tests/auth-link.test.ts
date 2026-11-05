import { test } from 'vitest'
import { expect } from 'vitest'
import { localStorageAuthStorage } from '../graphql/auth-link'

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
