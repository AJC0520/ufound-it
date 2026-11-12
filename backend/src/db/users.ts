import crypto from 'node:crypto'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'

export interface User {
  id: number
  username: string
  email: string | null
  createdAt: string
}

/**
 * Hash a key with SHA-256, so the database stores only the hash.
 * The key is 32 random bytes, which cannot be guessed, so a slow password
 * hash like PBKDF2 adds nothing. It only blocked Node for about 66 ms on
 * every request with a key. SHA-256 takes microseconds, and the same key
 * always gives the same hash, so the lookup can use an index.
 */
export function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex')
}

/**
 * Generate a random key (32 bytes, 256 bits) as a hex string.
 * This will be returned to the client once and stored hashed in the database.
 */
export function generateKey(): string {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * Create an anonymous user with a random username and generated key.
 * Returns the user and the key (which should be returned to the client once).
 */
export async function createAnonymousUser(): Promise<{
  user: User
  key: string
}> {
  const key = generateKey()
  const keyHash = hashKey(key)
  const username = `anonymous_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`

  const connection = await pool.getConnection()
  try {
    const [result] = await connection.execute(
      `INSERT INTO USERS (USERNAME, PASSWORD_HASH, EMAIL, CREATED_AT)
       VALUES (?, ?, NULL, CURRENT_TIMESTAMP)`,
      [username, keyHash],
    )

    const insertResult = result as unknown as { insertId: number }
    const userId = insertResult.insertId

    return {
      user: {
        id: userId,
        username,
        email: null,
        createdAt: new Date().toISOString(),
      },
      key,
    }
  } finally {
    connection.release()
  }
}

/**
 * Find a user by their key hash.
 * Returns null if the key doesn't match any user.
 */
export async function findUserByKeyHash(keyHash: string): Promise<User | null> {
  const [rows] = await pool.execute(
    `SELECT USER_ID AS id, USERNAME AS username, EMAIL AS email, CREATED_AT AS createdAt
     FROM USERS WHERE PASSWORD_HASH = ?`,
    [keyHash],
  )

  const users = rows as RowDataPacket[]
  if (users.length === 0) return null

  return {
    id: users[0].id,
    username: users[0].username,
    email: users[0].email,
    createdAt: new Date(users[0].createdAt).toISOString(),
  }
}

export async function authenticateUser(
  authorization: string | undefined,
): Promise<User | null> {
  const match = authorization?.match(/^Bearer\s+(\S+)$/i)
  if (!match) return null
  return findUserByKeyHash(hashKey(match[1]))
}

/**
 * Find a user by ID.
 */
export async function findUserById(userId: number): Promise<User | null> {
  const [rows] = await pool.execute(
    `SELECT USER_ID AS id, USERNAME AS username, EMAIL AS email, CREATED_AT AS createdAt
     FROM USERS WHERE USER_ID = ?`,
    [userId],
  )

  const users = rows as RowDataPacket[]
  if (users.length === 0) return null

  return {
    id: users[0].id,
    username: users[0].username,
    email: users[0].email,
    createdAt: new Date(users[0].createdAt).toISOString(),
  }
}
