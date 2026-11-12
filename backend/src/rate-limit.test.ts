import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { describe, it } from 'node:test'
import { clientIp, createRateLimiter } from './rate-limit.ts'

describe('rate limiter', () => {
  function limiter(limit = 2) {
    let time = 0
    const limiter = createRateLimiter({
      limit,
      windowMs: 60_000,
      now: () => time,
    })
    return {
      hit: (key: string) => limiter.hit(key),
      clear: () => limiter.clear(),
      advance: (ms: number) => {
        time += ms
      },
    }
  }

  it('allows the limit and then says how long to wait', () => {
    const { hit, advance } = limiter()
    assert.equal(hit('a'), 0)
    advance(15_000)
    assert.equal(hit('a'), 0)
    assert.equal(hit('a'), 45)
  })

  it('allows the key again when its window has ended', () => {
    const { hit, advance } = limiter(1)
    hit('a')
    advance(59_999)
    assert.ok(hit('a') > 0)
    advance(1)
    assert.equal(hit('a'), 0)
  })

  it('counts each key on its own', () => {
    const { hit } = limiter(1)
    assert.equal(hit('a'), 0)
    assert.equal(hit('b'), 0)
    assert.ok(hit('a') > 0)
  })

  it('keeps limiting keys whose window is still open after many others', () => {
    const { hit, advance } = limiter(1)
    hit('a')
    advance(30_000)
    for (let i = 0; i < 10_001; i++) hit(`other-${i}`)
    assert.ok(hit('a') > 0)
  })

  it('forgets every key when cleared', () => {
    const { hit, clear } = limiter(1)
    hit('a')
    clear()
    assert.equal(hit('a'), 0)
  })
})

describe('client IP', () => {
  function request(remoteAddress: string | undefined, forwarded?: string) {
    return {
      socket: { remoteAddress },
      headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
    } as unknown as IncomingMessage
  }

  it('uses the address Apache appended when the request comes from localhost', () => {
    assert.equal(clientIp(request('127.0.0.1', '203.0.113.7')), '203.0.113.7')
    assert.equal(clientIp(request('::1', '2001:db8::1')), '2001:db8::1')
  })

  it('ignores addresses the client put in the header itself', () => {
    assert.equal(
      clientIp(request('127.0.0.1', '10.0.0.1, 198.51.100.2 , 203.0.113.7')),
      '203.0.113.7',
    )
  })

  it('ignores the header on requests that did not pass through Apache', () => {
    assert.equal(
      clientIp(request('198.51.100.2', '203.0.113.7')),
      '198.51.100.2',
    )
  })

  it('uses localhost when a local request has no header, as in development', () => {
    assert.equal(clientIp(request('127.0.0.1')), '127.0.0.1')
    assert.equal(clientIp(request('127.0.0.1', ' ')), '127.0.0.1')
  })

  it('returns undefined when the connection has no address', () => {
    assert.equal(clientIp(request(undefined, '203.0.113.7')), undefined)
  })
})
