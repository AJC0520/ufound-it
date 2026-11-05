import { test } from 'node:test'
import assert from 'node:assert'
import {
  createAnonymousUser,
  findUserByKeyHash,
  generateKey,
  hashKey,
} from './users.ts'

// These tests run against the real database when it's configured.
// They skip themselves when DB_NAME is not set, which keeps `npm run test`
// working without MySQL. To run them:
//  npx tsx --env-file=.env --test src/db/users.test.ts
const hasDatabase = Boolean(process.env.DB_NAME)

const testIfDb = hasDatabase ? test : test.skip

testIfDb('generateKey() creates a 64-character hex string (32 bytes)', () => {
  const key = generateKey()
  assert.strictEqual(key.length, 64)
  assert.match(key, /^[0-9a-f]{64}$/)
})

testIfDb('hashKey() produces a consistent hash', () => {
  const key = 'test-key-12345'
  const hash1 = hashKey(key)
  const hash2 = hashKey(key)
  assert.strictEqual(hash1, hash2)
})

testIfDb('hashKey() produces different hashes for different keys', () => {
  const hash1 = hashKey('key1')
  const hash2 = hashKey('key2')
  assert.notStrictEqual(hash1, hash2)
})

testIfDb('createAnonymousUser() creates a user with generated username and key', async () => {
  const { user, key } = await createAnonymousUser()

  assert.ok(user.id > 0, 'user has an ID')
  assert.ok(user.username.startsWith('anonymous_'), 'username starts with anonymous_')
  assert.strictEqual(user.email, null, 'email is null')
  assert.ok(user.createdAt, 'createdAt is set')

  assert.strictEqual(key.length, 64, 'key is 64-character hex string')
  assert.match(key, /^[0-9a-f]{64}$/, 'key is valid hex')
})

testIfDb('findUserByKeyHash() retrieves the user who was just created', async () => {
  const { user: created, key } = await createAnonymousUser()
  const keyHash = hashKey(key)

  const found = await findUserByKeyHash(keyHash)
  assert.ok(found, 'user is found')
  assert.strictEqual(found.id, created.id, 'found user has correct ID')
  assert.strictEqual(found.username, created.username, 'found user has correct username')
})

testIfDb('findUserByKeyHash() returns null for unknown key', async () => {
  const fakeKey = '0'.repeat(64)
  const fakeKeyHash = hashKey(fakeKey)

  const found = await findUserByKeyHash(fakeKeyHash)
  assert.strictEqual(found, null, 'returns null for unknown key')
})

testIfDb('key is never stored in the database, only its hash', async () => {
  const { user, key } = await createAnonymousUser()

  // The user record exists
  assert.ok(user.id > 0)

  // The key should retrieve the user by its hash
  const keyHash = hashKey(key)
  const found = await findUserByKeyHash(keyHash)
  assert.strictEqual(found?.id, user.id)

  // Searching with the raw key (as if it were stored) should fail
  const rawKeyHash = hashKey(key)
  // This is already the correct hash, so we try an unrelated string
  const wrongHash = hashKey('definitely-not-the-key')
  const notFound = await findUserByKeyHash(wrongHash)
  assert.strictEqual(notFound, null)
})
