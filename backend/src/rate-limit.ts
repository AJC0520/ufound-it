import type { IncomingMessage } from 'node:http'
import { GraphQLError } from 'graphql'

const HOUR = 60 * 60 * 1000

// Above this many tracked clients, entries whose window has ended are
// dropped, so the map cannot grow forever.
const SWEEP_ABOVE = 10_000

export interface RateLimiter {
  readonly limit: number
  readonly windowMs: number
  /**
   * Counts one request from `key`. Returns 0 if it is allowed, or the
   * number of seconds until `key` may try again.
   */
  hit(key: string): number
  clear(): void
}

/**
 * Allows `limit` requests per key in a fixed window of `windowMs` that
 * starts at the key's first request. The counts live in memory, so they
 * reset when the server restarts. That is enough to slow down spam from one
 * client, and needs no extra tables or services.
 */
export function createRateLimiter({
  limit,
  windowMs,
  now = Date.now,
}: {
  limit: number
  windowMs: number
  now?: () => number
}): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>()

  return {
    limit,
    windowMs,
    hit(key) {
      const time = now()
      const current = windows.get(key)
      if (!current || current.resetAt <= time) {
        if (windows.size >= SWEEP_ABOVE) {
          for (const [other, window] of windows) {
            if (window.resetAt <= time) windows.delete(other)
          }
        }
        windows.set(key, { count: 1, resetAt: time + windowMs })
        return 0
      }
      if (current.count < limit) {
        current.count++
        return 0
      }
      return Math.ceil((current.resetAt - time) / 1000)
    },
    clear() {
      windows.clear()
    },
  }
}

// A normal visitor creates one account and a few sightings. The limits leave
// room for testing, grading and demos from a shared network like a campus,
// where many people share one address. docs/api.md explains the choice.
export const rateLimits = {
  createSighting: createRateLimiter({ limit: 30, windowMs: HOUR }),
  createAnonymousUser: createRateLimiter({ limit: 30, windowMs: HOUR }),
}

export function clearRateLimits() {
  for (const limiter of Object.values(rateLimits)) limiter.clear()
}

/**
 * Throws RATE_LIMITED if `clientIp` has used up its limit. A missing IP
 * shares one limit with every other missing IP rather than being let through.
 */
export function enforceRateLimit(
  limiter: RateLimiter,
  clientIp: string | undefined,
) {
  const retryAfterSeconds = limiter.hit(clientIp ?? 'unknown')
  if (retryAfterSeconds > 0) {
    const minutes = Math.ceil(retryAfterSeconds / 60)
    throw new GraphQLError(
      `Too many requests from your network. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      { extensions: { code: 'RATE_LIMITED', retryAfterSeconds } },
    )
  }
}

// Apache and the Vite dev proxy both connect from this machine.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * The address of the client that made the request. Behind Apache, the
 * connection comes from localhost and Apache appends the real client to
 * X-Forwarded-For. Only that last entry is trusted, since a client can put
 * anything in the earlier ones. A request that does not come from localhost
 * has not passed through Apache, so its header is ignored.
 */
export function clientIp(req: Pick<IncomingMessage, 'headers' | 'socket'>) {
  const peer = req.socket.remoteAddress
  if (!peer || !LOOPBACK.has(peer)) return peer
  const forwarded = [req.headers['x-forwarded-for'] ?? []].flat().join(',')
  return forwarded.split(',').at(-1)?.trim() || peer
}
