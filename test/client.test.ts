import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Clickmails, ConnectionError, NotFoundError, RateLimitError, ServerError, ValidationError } from '../src'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

type Call = { url: string; method: string; headers: Headers; body: string }
function mock(...responses: (Response | Error | ((call: Call) => Response))[]) {
    const calls: Call[] = []
    const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init)
        const call = { url: request.url, method: request.method, headers: request.headers, body: await request.text() }
        calls.push(call)
        const next = responses[Math.min(calls.length - 1, responses.length - 1)]
        if (next instanceof Error) throw next
        return typeof next === 'function' ? next(call) : next.clone()
    })
    return { calls, fetch: fetch as unknown as typeof globalThis.fetch }
}
const client = (m: ReturnType<typeof mock>, extra = {}) =>
    new Clickmails({ apiKey: 'cm_test_key', baseUrl: 'https://api.test', fetch: m.fetch, ...extra })

const message = { from: 'a@mail.example.com', to: ['b@example.com'], subject: 'Hi', text: 'Hello' }
const accepted = { id: 'em_1', status: 'queued' }

// retry backoff sleeps for real otherwise
beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0))
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
const settle = async (promise: Promise<unknown>) => {
    const result = promise.then((v) => ({ v }), (e) => ({ e }))
    await vi.advanceTimersByTimeAsync(60_000)
    return result
}

describe('requests', () => {
    it('sends the key as a bearer token and a generated idempotency key', async () => {
        const m = mock(json(accepted, 202))
        const result = await client(m).emails.send(message)
        expect(result).toEqual(accepted)
        const [call] = m.calls
        expect(call.url).toBe('https://api.test/v1/emails')
        expect(call.method).toBe('POST')
        expect(call.headers.get('authorization')).toBe('Bearer cm_test_key')
        expect(call.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/)
        expect(call.headers.get('user-agent')).toMatch(/^clickmails-node\//)
        expect(JSON.parse(call.body)).toEqual(message)
    })

    it('uses the idempotency key you give', async () => {
        const m = mock(json(accepted, 202))
        await client(m).emails.send(message, { idempotencyKey: 'order-42' })
        expect(m.calls[0].headers.get('idempotency-key')).toBe('order-42')
    })

    it('puts ids in the path and options in the query', async () => {
        const m = mock(json({ id: 'a/b' }), json({ data: [], nextCursor: null }))
        const c = client(m)
        await c.emails.get('a/b')
        await c.emails.list({ limit: 5, projectId: 'p1' })
        expect(m.calls[0].url).toBe('https://api.test/v1/emails/a%2Fb')
        expect(new URL(m.calls[1].url).searchParams.toString()).toBe('limit=5&projectId=p1')
    })

    it('does not send the dashboard cookie scheme', async () => {
        const m = mock(json({ data: [] }))
        await client(m).domains.list()
        expect(m.calls[0].headers.get('cookie')).toBeNull()
        expect(m.calls[0].headers.get('authorization')).toBe('Bearer cm_test_key')
    })

    it('trims a trailing slash from the base url', async () => {
        const m = mock(json({ data: [] }))
        await client(m, { baseUrl: 'https://api.test///' }).domains.list()
        expect(m.calls[0].url).toBe('https://api.test/v1/domains')
    })

    it('needs an API key', () => {
        const saved = process.env.CLICKMAILS_API_KEY
        delete process.env.CLICKMAILS_API_KEY
        expect(() => new Clickmails()).toThrow(/Missing API key/)
        process.env.CLICKMAILS_API_KEY = 'cm_test_env'
        expect(() => new Clickmails()).not.toThrow()
        if (saved) process.env.CLICKMAILS_API_KEY = saved
        else delete process.env.CLICKMAILS_API_KEY
    })
})

describe('errors', () => {
    it('turns an error body into a typed error', async () => {
        const body = { error: { code: 'validation_error', message: 'to: Required', requestId: 'req_9' } }
        const error = await client(mock(json(body, 422))).emails.send(message).catch((e) => e)
        expect(error).toBeInstanceOf(ValidationError)
        expect(error).toMatchObject({ status: 422, code: 'validation_error', message: 'to: Required', requestId: 'req_9' })
    })

    it('maps 404', async () => {
        const error = await client(mock(json({ error: { code: 'not_found', message: 'Email not found' } }, 404))).emails.get('x').catch((e) => e)
        expect(error).toBeInstanceOf(NotFoundError)
    })

    it('copes with a body that is not json', async () => {
        const error = await client(mock(new Response('Bad gateway', { status: 502 })), { maxRetries: 0 }).emails.get('x').catch((e) => e)
        expect(error).toBeInstanceOf(ServerError)
        expect(error.code).toBe('unknown_error')
    })
})

describe('retries', () => {
    it('retries a send with the same idempotency key', async () => {
        vi.useFakeTimers()
        const m = mock(json({ error: { code: 'internal', message: 'x' } }, 503), json(accepted, 202))
        const outcome: any = await settle(client(m).emails.send(message))
        expect(outcome.v).toEqual(accepted)
        expect(m.calls).toHaveLength(2)
        expect(m.calls[0].headers.get('idempotency-key')).toBe(m.calls[1].headers.get('idempotency-key'))
    })

    it('honours Retry-After on 429 and stops at maxRetries', async () => {
        vi.useFakeTimers()
        const limited = json({ error: { code: 'rate_limited', message: 'Too many requests' } }, 429, { 'retry-after': '3' })
        const m = mock(limited)
        const outcome: any = await settle(client(m, { maxRetries: 2 }).emails.list())
        expect(outcome.e).toBeInstanceOf(RateLimitError)
        expect(outcome.e.retryAfter).toBe(3)
        expect(m.calls).toHaveLength(3)
    })

    it('does not repeat a POST that has no idempotency key', async () => {
        const m = mock(json({ error: { code: 'internal', message: 'x' } }, 503))
        const error = await client(m).emails.cancel('em_1').catch((e) => e)
        expect(error).toBeInstanceOf(ServerError)
        expect(m.calls).toHaveLength(1)
    })

    it('retries a read after a network error', async () => {
        vi.useFakeTimers()
        const m = mock(new TypeError('fetch failed'), json({ data: [] }))
        const outcome: any = await settle(client(m).domains.list())
        expect(outcome.v).toEqual({ data: [] })
        expect(m.calls).toHaveLength(2)
    })

    it('reports a connection error when retries run out', async () => {
        const m = mock(new TypeError('fetch failed'))
        const error = await client(m, { maxRetries: 0 }).domains.list().catch((e) => e)
        expect(error).toBeInstanceOf(ConnectionError)
    })

    it('times out', async () => {
        const fetch = ((input: Request) => new Promise((_, reject) => input.signal.addEventListener('abort', () => reject(input.signal.reason)))) as unknown as typeof globalThis.fetch
        const error = await new Clickmails({ apiKey: 'k', baseUrl: 'https://api.test', fetch, timeoutMs: 20, maxRetries: 0 }).domains.list().catch((e) => e)
        expect(error).toBeInstanceOf(ConnectionError)
        expect(error.message).toMatch(/timed out/)
    })
})

describe('pagination', () => {
    it('walks every page', async () => {
        const m = mock(
            (call) => json({ data: [{ id: '1' }, { id: '2' }], nextCursor: 'c2' }),
            (call) => json({ data: [{ id: '3' }], nextCursor: null }),
        )
        const ids: string[] = []
        for await (const email of client(m).emails.listAutoPaging({ limit: 2 })) ids.push(email.id)
        expect(ids).toEqual(['1', '2', '3'])
        expect(new URL(m.calls[1].url).searchParams.get('cursor')).toBe('c2')
    })
})
