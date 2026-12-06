import { WebhookVerificationError } from './errors'
import type { WebhookEvent } from './generated/types.gen'
import { WebhooksResource } from './resources.gen'

const encoder = new TextEncoder()
const hexToBytes = (hex: string) => {
    if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) return undefined
    return Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16))
}

export interface VerifyWebhookInput {
    /** The raw request body, exactly as received. Do not parse and re-serialize it. */
    payload: string | Uint8Array
    /** The request headers: a Headers object or a plain object (names are case insensitive). */
    headers: Headers | Record<string, string | string[] | undefined>
    /** The signing secret of the endpoint (`whsec_...`), shown once when the endpoint is created. */
    secret: string
    /** Reject requests older than this many seconds. Defaults to 300. Protects against replays. */
    toleranceSeconds?: number
}

const header = (headers: VerifyWebhookInput['headers'], name: string) => {
    if (headers instanceof Headers) return headers.get(name) ?? undefined
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name)
    const value = key ? headers[key] : undefined
    return Array.isArray(value) ? value[0] : value
}

/**
 * Checks the signature of a webhook request and returns the event. Throws WebhookVerificationError when the
 * request is not from Clickmails, was altered, or is too old.
 */
export async function verifyWebhook(input: VerifyWebhookInput): Promise<WebhookEvent> {
    const id = header(input.headers, 'clickmails-id')
    const timestamp = header(input.headers, 'clickmails-timestamp')
    const signature = header(input.headers, 'clickmails-signature')
    if (!id || !timestamp || !signature) throw new WebhookVerificationError('Missing Clickmails signature headers')

    const age = Math.abs(Date.now() / 1000 - Number(timestamp))
    if (!Number.isFinite(age) || age > (input.toleranceSeconds ?? 300)) {
        throw new WebhookVerificationError('Timestamp is outside the allowed tolerance')
    }

    const body = typeof input.payload === 'string' ? input.payload : new TextDecoder().decode(input.payload)
    const expected = hexToBytes(signature.startsWith('v1=') ? signature.slice(3) : '')
    if (!expected) throw new WebhookVerificationError('Unsupported signature format')

    const key = await crypto.subtle.importKey('raw', encoder.encode(input.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
    // subtle.verify compares in constant time
    if (!(await crypto.subtle.verify('HMAC', key, expected, encoder.encode(`${id}.${timestamp}.${body}`)))) {
        throw new WebhookVerificationError('Signature does not match')
    }
    return JSON.parse(body) as WebhookEvent
}

/** Webhook endpoint calls, plus signature verification for the requests we send you. */
export class Webhooks extends WebhooksResource {
    /** See {@link verifyWebhook}. */
    verify(input: VerifyWebhookInput): Promise<WebhookEvent> {
        return verifyWebhook(input)
    }
}
