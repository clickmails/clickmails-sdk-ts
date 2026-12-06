export { Clickmails, type ClickmailsOptions } from './client'
export {
    AuthenticationError, ClickmailsError, ConflictError, ConnectionError, NotFoundError, PermissionError,
    RateLimitError, ServerError, ValidationError, WebhookVerificationError,
} from './errors'
export { type RequestOptions } from './transport'
export { verifyWebhook, type VerifyWebhookInput } from './webhooks'
export type * from './generated/types.gen'
export { VERSION } from './version'
