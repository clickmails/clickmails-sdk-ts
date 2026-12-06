import { type Client, createClient, createConfig } from './generated/client'
import { ClickmailsError, ConnectionError, errorFor } from './errors'
import { VERSION } from './version'

export interface RequestOptions {
    /** Makes a send safe to repeat. One is created for you when you leave it out. */
    idempotencyKey?: string
    /** Cancel the request. */
    signal?: AbortSignal
    /** Extra headers for this request. */
    headers?: Record<string, string>
    /** Overrides the client timeout for this request. */
    timeoutMs?: number
    /** Overrides the client retry count for this request. */
    maxRetries?: number
}

export interface TransportConfig {
    apiKey: string
    baseUrl: string
    maxRetries: number
    timeoutMs: number
    fetch?: typeof fetch
    headers?: Record<string, string>
}

type Result = { data?: unknown; error?: unknown; response?: Response }
type Operation = (options: any) => Promise<Result>

export const newIdempotencyKey = () => globalThis.crypto.randomUUID()

const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504])
const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms)
        signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true })
    })

/** Waits for the delay the API asked for, or backs off exponentially with jitter. */
export const retryDelayMs = (attempt: number, retryAfter: string | null) => {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 60) * 1000
    return Math.min(500 * 2 ** attempt, 8000) * (0.75 + Math.random() * 0.5)
}

function combine(signals: (AbortSignal | undefined)[]) {
    const active = signals.filter((s): s is AbortSignal => !!s)
    if (active.length === 1) return active[0]
    const controller = new AbortController()
    for (const signal of active) {
        if (signal.aborted) controller.abort(signal.reason)
        else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
    }
    return controller.signal
}

export class Transport {
    private readonly client: Client

    constructor(private readonly config: TransportConfig) {
        this.client = createClient(
            createConfig({
                baseUrl: config.baseUrl,
                // the spec lists a cookie scheme for dashboard use: only send the key as a bearer token
                auth: (auth) => (auth.type === 'http' ? config.apiKey : undefined),
                headers: { 'user-agent': `clickmails-node/${VERSION}`, ...config.headers },
                ...(config.fetch ? { fetch: config.fetch } : {}),
            }),
        )
    }

    /**
     * Runs a generated operation. Retries connection errors, 408, 429 and 5xx with backoff, but only when
     * repeating the request is safe: reads, deletes, and sends that carry an idempotency key.
     */
    async call<R>(operation: Operation, params: Record<string, any>, options: RequestOptions, method: string): Promise<R> {
        const maxRetries = options.maxRetries ?? this.config.maxRetries
        const repeatable = method === 'GET' || method === 'DELETE' || !!params.headers?.['idempotency-key']
        const timeoutMs = options.timeoutMs ?? this.config.timeoutMs

        for (let attempt = 0; ; attempt++) {
            const signal = combine([options.signal, AbortSignal.timeout(timeoutMs)])
            let result: Result | undefined
            let failure: unknown
            try {
                result = await operation({
                    client: this.client,
                    throwOnError: false,
                    signal,
                    ...params,
                    headers: { ...params.headers, ...options.headers },
                })
            } catch (error) {
                failure = error
            }
            // the generated client reports a failed fetch as an error without a response
            if (failure === undefined && !result?.response) failure = result?.error ?? new Error('No response')

            const canRetry = repeatable && attempt < maxRetries && !options.signal?.aborted
            if (failure !== undefined) {
                if (options.signal?.aborted) throw failure
                if (canRetry) { await sleep(retryDelayMs(attempt, null), options.signal); continue }
                throw new ConnectionError(
                    signal.aborted ? `Request timed out after ${timeoutMs} ms` : `Could not reach the Clickmails API: ${String(failure)}`,
                    { cause: failure },
                )
            }

            const response = result!.response!
            if (response.ok) return result!.data as R
            if (canRetry && RETRY_STATUS.has(response.status)) {
                await sleep(retryDelayMs(attempt, response.headers.get('retry-after')), options.signal)
                continue
            }
            throw errorFor(response.status, result!.error, response.headers)
        }
    }
}

export { ClickmailsError }
