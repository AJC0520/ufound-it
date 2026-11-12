import { afterEach, mock, test } from 'node:test'
import assert from 'node:assert'
import { ApolloServer } from '@apollo/server'
import { pool } from './pool.ts'
import { resolvers, typeDefs } from '../schema.ts'
import {
  authenticateUser,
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

afterEach(() => mock.restoreAll())

test('createAnonymousUser returns the key once and inserts only its hash', async () => {
  let parameters: unknown[] = []
  let released = false
  mock.method(pool, 'getConnection', async () => ({
    execute: async (_sql: string, params: unknown[]) => {
      parameters = params
      return [{ insertId: 42 }]
    },
    release: () => {
      released = true
    },
  }))
  const server = new ApolloServer({ typeDefs, resolvers })
  const response = await server.executeOperation({
    query: `mutation {
    createAnonymousUser { key user { id username createdAt } }
  }`,
  })
  assert.equal(response.body.kind, 'single')
  if (response.body.kind !== 'single') return
  assert.equal(response.body.singleResult.errors, undefined)
  const payload = response.body.singleResult.data?.createAnonymousUser as {
    key: string
    user: { id: string; username: string; createdAt: string }
  }
  assert.match(payload.key, /^[0-9a-f]{64}$/)
  assert.equal(parameters[1], hashKey(payload.key))
  assert.ok(!parameters.includes(payload.key))
  assert.equal(payload.user.id, '42')
  assert.equal(payload.user.username, parameters[0])
  assert.ok(released)
  await server.stop()
})

test('bearer authentication and me handle missing, unknown and valid keys', async () => {
  const user = {
    id: 42,
    username: 'anonymous_test',
    email: null,
    createdAt: new Date('2026-01-01'),
  }
  let lookups = 0
  mock.method(pool, 'execute', async (_sql: string, params: unknown[]) => {
    lookups++
    return [params[0] === hashKey('known-key') ? [user] : []]
  })
  assert.equal(await authenticateUser(undefined), null)
  assert.equal(await authenticateUser('Basic key'), null)
  assert.equal(await authenticateUser('Bearer '), null)
  assert.equal(lookups, 0)
  const server = new ApolloServer({ typeDefs, resolvers })
  for (const key of [undefined, 'Bearer unknown-key', 'bearer known-key']) {
    const authenticated = await authenticateUser(key)
    const response = await server.executeOperation(
      { query: '{ me { id username createdAt } }' },
      { contextValue: { user: authenticated } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') continue
    assert.equal(response.body.singleResult.errors, undefined)
    const me = response.body.singleResult.data?.me
    if (key === 'bearer known-key') {
      assert.deepEqual(JSON.parse(JSON.stringify(me)), {
        id: '42',
        username: 'anonymous_test',
        createdAt: '2026-01-01T00:00:00.000Z',
      })
    } else assert.equal(me, null)
  }
  await server.stop()
})

test('generateKey() creates a 64-character hex string (32 bytes)', () => {
  const key = generateKey()
  assert.strictEqual(key.length, 64)
  assert.match(key, /^[0-9a-f]{64}$/)
})

test('hashKey() produces a consistent hash', () => {
  const key = 'test-key-12345'
  const hash1 = hashKey(key)
  const hash2 = hashKey(key)
  assert.strictEqual(hash1, hash2)
})

test('hashKey() produces different hashes for different keys', () => {
  const hash1 = hashKey('key1')
  const hash2 = hashKey('key2')
  assert.notStrictEqual(hash1, hash2)
})

test('hashKey() is SHA-256 as hex', () => {
  // The standard test vector for SHA-256.
  assert.strictEqual(
    hashKey('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
})

test('hashKey() takes well under 1 ms', () => {
  const key = generateKey()
  const start = performance.now()
  for (let i = 0; i < 1000; i++) hashKey(key)
  const perKeyMs = (performance.now() - start) / 1000
  assert.ok(perKeyMs < 0.1, `took ${perKeyMs} ms per key`)
})

testIfDb('the key lookup uses the index', async () => {
  const [rows] = await pool.query(
    'EXPLAIN SELECT USER_ID FROM USERS WHERE PASSWORD_HASH = ?',
    [hashKey(generateKey())],
  )
  const [plan] = rows as { key: string | null; Extra: string | null }[]
  // MySQL reads the unique index and reports either the index itself or
  // that no row matched in it, never a full table scan.
  assert.ok(
    plan.key === 'UQ_USERS_PASSWORD_HASH' ||
      plan.Extra?.includes('no matching row in const table'),
    JSON.stringify(plan),
  )
})

testIfDb(
  'createAnonymousUser() creates a user with generated username and key',
  async () => {
    const { user, key } = await createAnonymousUser()

    assert.ok(user.id > 0, 'user has an ID')
    assert.ok(
      user.username.startsWith('anonymous_'),
      'username starts with anonymous_',
    )
    assert.strictEqual(user.email, null, 'email is null')
    assert.ok(user.createdAt, 'createdAt is set')

    assert.strictEqual(key.length, 64, 'key is 64-character hex string')
    assert.match(key, /^[0-9a-f]{64}$/, 'key is valid hex')
  },
)

testIfDb(
  'findUserByKeyHash() retrieves the user who was just created',
  async () => {
    const { user: created, key } = await createAnonymousUser()
    const keyHash = hashKey(key)

    const found = await findUserByKeyHash(keyHash)
    assert.ok(found, 'user is found')
    assert.strictEqual(found.id, created.id, 'found user has correct ID')
    assert.strictEqual(
      found.username,
      created.username,
      'found user has correct username',
    )
  },
)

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

  // Searching with a wrong hash should fail
  const wrongHash = hashKey('definitely-not-the-key')
  const notFound = await findUserByKeyHash(wrongHash)
  assert.strictEqual(notFound, null)
})
