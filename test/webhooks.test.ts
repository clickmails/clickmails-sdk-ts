import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { Clickmails, WebhookVerificationError, verifyWebhook } from '../src'

const secret = 'whsec_test'
const event = { id: 'evt_1', type: 'email.delivered', createdAt: '2026-12-06T10:00:00.000Z', data: { emailId: 'em_1' } }
const body = JSON.stringify(event)

// the same scheme the API signs with
const sign = (id: string, timestamp: number, payload: string, key = secret) =>
    `v1=${createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('hex')}`
const headers = (timestamp = Math.floor(Date.now() / 1000), payload = body, key = secret) => ({
    'clickmails-id': 'del_1',
    'clickmails-timestamp': String(timestamp),
    'clickmails-signature': sign('del_1', timestamp, payload, key),
})

describe('webhook verification', () => {
    it('returns the event for a valid request', async () => {
        expect(await verifyWebhook({ payload: body, headers: headers(), secret })).toEqual(event)
    })

    it('accepts a Headers object and bytes', async () => {
        const result = await verifyWebhook({ payload: new TextEncoder().encode(body), headers: new Headers(headers()), secret })
        expect(result.id).toBe('evt_1')
    })

    it('is reachable from the client', async () => {
        const client = new Clickmails({ apiKey: 'k' })
        expect((await client.webhooks.verify({ payload: body, headers: headers(), secret })).type).toBe('email.delivered')
    })

    it('rejects a wrong secret', async () => {
        await expect(verifyWebhook({ payload: body, headers: headers(undefined, body, 'other'), secret })).rejects.toThrow(WebhookVerificationError)
    })

    it('rejects a changed body', async () => {
        await expect(verifyWebhook({ payload: body.replace('em_1', 'em_2'), headers: headers(), secret })).rejects.toThrow(/does not match/)
    })

    it('rejects an old timestamp', async () => {
        const old = Math.floor(Date.now() / 1000) - 3600
        await expect(verifyWebhook({ payload: body, headers: headers(old), secret })).rejects.toThrow(/tolerance/)
        await expect(verifyWebhook({ payload: body, headers: headers(old), secret, toleranceSeconds: 7200 })).resolves.toBeTruthy()
    })

    it('rejects missing or malformed headers', async () => {
        await expect(verifyWebhook({ payload: body, headers: {}, secret })).rejects.toThrow(/Missing/)
        await expect(verifyWebhook({ payload: body, headers: { ...headers(), 'clickmails-signature': 'v2=abc' }, secret })).rejects.toThrow(/format/)
    })

    it('reads header names case insensitively', async () => {
        const upper = Object.fromEntries(Object.entries(headers()).map(([k, v]) => [k.toUpperCase(), v]))
        await expect(verifyWebhook({ payload: body, headers: upper, secret })).resolves.toBeTruthy()
    })
})
