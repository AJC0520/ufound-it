import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import { resetBetweenTests, server } from './helpers.ts'

resetBetweenTests()

async function errorsOf(query: string, variables?: Record<string, unknown>) {
  const response = await server.executeOperation(
    { query, variables },
    { contextValue: { user: null } },
  )
  assert.equal(response.body.kind, 'single')
  return response.body.singleResult.errors ?? []
}

describe('error messages', () => {
  it('hides database errors and logs them instead', async () => {
    const mysqlError = Object.assign(
      new Error("Incorrect DATETIME value: 'x' for column 'DATETIME'"),
      { code: 'ER_TRUNCATED_WRONG_VALUE', sqlMessage: 'secret' },
    )
    mock.method(pool, 'query', () => Promise.reject(mysqlError))
    const logged = mock.method(console, 'error', () => {})

    const errors = await errorsOf(`{ sighting(id: "1") { id } }`)

    assert.equal(errors.length, 1)
    assert.equal(errors[0].extensions?.code, 'INTERNAL_SERVER_ERROR')
    assert.doesNotMatch(errors[0].message, /DATETIME/)
    assert.deepEqual(Object.keys(errors[0].extensions ?? {}), ['code'])
    assert.deepEqual(errors[0].path, ['sighting'])
    assert.equal(logged.mock.callCount(), 1)
    assert.equal(logged.mock.calls[0].arguments[0], mysqlError)
  })

  it('keeps the code and message of our own errors', async () => {
    const logged = mock.method(console, 'error', () => {})

    const errors = await errorsOf(`{ onThisDay(month: 2, day: 30) { count } }`)

    assert.equal(errors.length, 1)
    assert.equal(errors[0].extensions?.code, 'BAD_USER_INPUT')
    assert.equal(errors[0].message, '2/30 is not a date.')
    assert.equal(logged.mock.callCount(), 0)
  })
})
