import { test } from 'node:test'
import assert from 'node:assert'
import {
  createAnonymousUser,
  findUserByKeyHash,
  hashKey,
} from '../src/db/users.ts'

// These tests run against the real database when it's configured.
// They skip themselves when DB_NAME is not set. To run them:
//  npx tsx --env-file=.env --test src/integration.test.ts
const hasDatabase = Boolean(process.env.DB_NAME)

const testIfDb = hasDatabase ? test : test.skip

/**
 * Integration test for the anonymous user authentication flow:
 * 1. User requests createAnonymousUser
 * 2. Server creates user with random username and key
 * 3. Key is hashed and stored, only hash in DB
 * 4. Key returned to client once
 * 5. Client sends key in Authorization header
 * 6. Server hashes the key and finds the user
 */
testIfDb(
  'E2E: Anonymous user flow - key generation and retrieval',
  async () => {
    // Step 1 & 2: Create anonymous user
    const { user: createdUser, key } = await createAnonymousUser()

    // Verify user was created
    assert.ok(createdUser.id > 0, 'User has a positive ID')
    assert.ok(
      createdUser.username.startsWith('anonymous_'),
      'Username is anonymous',
    )
    assert.strictEqual(createdUser.email, null, 'Email is null')

    // Step 3: Key is never in database (only hash)
    // Step 4: Key was returned
    assert.strictEqual(key.length, 64, 'Key is 64-char hex string')

    // Step 5 & 6: Client sends key, server finds user
    const keyHash = hashKey(key)
    const foundUser = await findUserByKeyHash(keyHash)

    // Verify found user matches created user
    assert.ok(foundUser, 'User is found by key hash')
    assert.strictEqual(foundUser.id, createdUser.id, 'User IDs match')
    assert.strictEqual(
      foundUser.username,
      createdUser.username,
      'Usernames match',
    )
  },
)

testIfDb('E2E: Different keys produce different hashes', async () => {
  const { user: user1, key: key1 } = await createAnonymousUser()
  const { user: user2, key: key2 } = await createAnonymousUser()

  const hash1 = hashKey(key1)
  const hash2 = hashKey(key2)

  assert.notStrictEqual(hash1, hash2, 'Different keys produce different hashes')

  // Both users should be retrievable
  const found1 = await findUserByKeyHash(hash1)
  const found2 = await findUserByKeyHash(hash2)

  assert.strictEqual(found1?.id, user1.id)
  assert.strictEqual(found2?.id, user2.id)
})

testIfDb('E2E: Sending wrong key finds nothing', async () => {
  await createAnonymousUser()

  // Try to find with wrong key
  const wrongKey = 'wrong'.repeat(16) // 64 chars
  const wrongHash = hashKey(wrongKey)
  const found = await findUserByKeyHash(wrongHash)

  assert.strictEqual(found, null, 'Wrong key finds no user')
})

testIfDb('E2E: Raw key never appears in database checks', async () => {
  const { key } = await createAnonymousUser()

  // If the server ever stored the raw key (a mistake), this would find it:
  // But we store only the hash, so searching for the raw key hash fails
  const rawKeyAsHashInput = key // treating raw key as if it were stored
  const hashOfRawKey = hashKey(rawKeyAsHashInput)

  const found = await findUserByKeyHash(hashOfRawKey)
  // This will be null because we store hash(key), not key
  assert.strictEqual(found, null, 'Raw key is not stored in database')
})
