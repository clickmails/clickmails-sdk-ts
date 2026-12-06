import { createResources } from './resources.gen'
import { Transport } from './transport'
import { Webhooks } from './webhooks'

export interface ClickmailsOptions {
    /** Your API key (`cm_live_...` or `cm_test_...`). Defaults to the CLICKMAILS_API_KEY environment variable. */
    apiKey?: string
    /** Defaults to https://api.clickmails.cc. */
    baseUrl?: string
    /** Retries for connection errors, 408, 429 and 5xx. Only requests that are safe to repeat are retried. Default 2. */
    maxRetries?: number
    /** Per request timeout in milliseconds. Default 30000. */
    timeoutMs?: number
    /** Use another fetch, for example in tests or behind a proxy. */
    fetch?: typeof fetch
    /** Headers sent with every request. */
    headers?: Record<string, string>
}

export class Clickmails {
    readonly emails
    readonly domains
    readonly webhooks: Webhooks

    constructor(options: ClickmailsOptions = {}) {
        const apiKey = options.apiKey ?? (typeof process !== 'undefined' ? process.env?.CLICKMAILS_API_KEY : undefined)
        if (!apiKey) {
            throw new Error('Missing API key: pass { apiKey } or set the CLICKMAILS_API_KEY environment variable')
        }
        const transport = new Transport({
            apiKey,
            baseUrl: (options.baseUrl ?? 'https://api.clickmails.cc').replace(/\/+$/, ''),
            maxRetries: options.maxRetries ?? 2,
            timeoutMs: options.timeoutMs ?? 30_000,
            fetch: options.fetch,
            headers: options.headers,
        })
        const resources = createResources(transport)
        this.emails = resources.emails
        this.domains = resources.domains
        this.webhooks = new Webhooks(transport)
    }
}
