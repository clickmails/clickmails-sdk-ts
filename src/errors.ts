/** An error response from the API. Branch on `code`, which is stable; `message` is for people. */
export class ClickmailsError extends Error {
    readonly status: number
    readonly code: string
    /** Quote this when contacting support. */
    readonly requestId?: string
    readonly headers: Headers

    constructor(status: number, code: string, message: string, requestId: string | undefined, headers: Headers) {
        super(message)
        this.name = new.target.name
        this.status = status
        this.code = code
        this.requestId = requestId
        this.headers = headers
    }
}

export class AuthenticationError extends ClickmailsError {}
export class PermissionError extends ClickmailsError {}
export class NotFoundError extends ClickmailsError {}
export class ConflictError extends ClickmailsError {}
export class ValidationError extends ClickmailsError {}
export class ServerError extends ClickmailsError {}

export class RateLimitError extends ClickmailsError {
    /** Seconds to wait, when the API said so. */
    get retryAfter(): number | undefined {
        const value = Number(this.headers.get('retry-after'))
        return Number.isFinite(value) && value > 0 ? value : undefined
    }
}

/** The request never produced a response: network failure or timeout. */
export class ConnectionError extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options)
        this.name = 'ConnectionError'
    }
}

export class WebhookVerificationError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'WebhookVerificationError'
    }
}

export function errorFor(status: number, body: unknown, headers: Headers): ClickmailsError {
    const detail = (body as { error?: { code?: string; message?: string; requestId?: string } } | undefined)?.error
    const code = detail?.code ?? 'unknown_error'
    const message = detail?.message ?? (typeof body === 'string' && body ? body : `Request failed with status ${status}`)
    const Type =
        status === 401 ? AuthenticationError
        : status === 403 ? PermissionError
        : status === 404 ? NotFoundError
        : status === 409 ? ConflictError
        : status === 422 ? ValidationError
        : status === 429 ? RateLimitError
        : status >= 500 ? ServerError
        : ClickmailsError
    return new Type(status, code, message, detail?.requestId, headers)
}
