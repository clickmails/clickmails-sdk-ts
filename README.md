# @clickmails/sdk

Official Node.js and TypeScript SDK for the [Clickmails](https://clickmails.cc) email API.

- Fully typed requests and responses, generated from the API's OpenAPI document
- Safe retries: automatic idempotency keys, backoff, `Retry-After`
- Typed errors with stable error codes
- Webhook signature verification
- Works in Node 20+, Bun, Deno, Cloudflare Workers (uses `fetch` and Web Crypto)

## Install

```sh
npm install @clickmails/sdk
```

## Send an email

```ts
import { Clickmails } from '@clickmails/sdk'

const clickmails = new Clickmails({ apiKey: process.env.CLICKMAILS_API_KEY })

const email = await clickmails.emails.send({
  from: 'hello@mail.example.com', // a verified domain assigned to your project
  to: ['user@example.com'],
  subject: 'Welcome aboard',
  html: '<p>Thanks for signing up.</p>',
})

console.log(email.id, email.status) // "queued"
```

The API key can also come from the `CLICKMAILS_API_KEY` environment variable. Keys starting with `cm_test_` never
reach the mail provider, so they are safe for development.

## Follow an email

```ts
const email = await clickmails.emails.get(id)          // status and per recipient delivery state
const { data } = await clickmails.emails.listEvents(id) // delivered, bounced, complained, ...
```

## DNS records

```ts
const { data } = await clickmails.domains.listDnsRecords(domainId)
for (const { recordType, name, value, priority, ttl } of data) {
  // name is relative to your DNS zone ("_clickmails"); fqdn has the full host. priority is set for MX only.
}
```

## Lists and pagination

```ts
const page = await clickmails.emails.list({ limit: 25 })
console.log(page.data, page.nextCursor)

// or let the SDK fetch every page
for await (const email of clickmails.emails.listAutoPaging({ limit: 100 })) {
  console.log(email.id)
}
```

## Idempotency and retries

Every send gets an `Idempotency-Key`, so the SDK can repeat a request after a timeout or a 5xx without sending the
email twice. Provide your own key to make a send safe to repeat across processes, for example per order:

```ts
await clickmails.emails.send(message, { idempotencyKey: `order-${order.id}-confirmation` })
```

Connection errors, `408`, `429` and `5xx` are retried up to `maxRetries` times (default 2) with exponential backoff,
honouring `Retry-After`. Only requests that are safe to repeat are retried: reads, deletes, and sends.

## Errors

```ts
import { ClickmailsError, RateLimitError, ValidationError } from '@clickmails/sdk'

try {
  await clickmails.emails.send(message)
} catch (error) {
  if (error instanceof RateLimitError) console.log('slow down', error.retryAfter)
  else if (error instanceof ValidationError) console.log(error.message)
  else if (error instanceof ClickmailsError) console.log(error.status, error.code, error.requestId)
  else throw error
}
```

Branch on `error.code`, which is stable. `message` is for people. Quote `requestId` when you contact support.
`AuthenticationError` (401), `PermissionError` (403), `NotFoundError` (404), `ConflictError` (409),
`ValidationError` (422), `RateLimitError` (429) and `ServerError` (5xx) all extend `ClickmailsError`. A request that
gets no response throws `ConnectionError`.

## Webhooks

Verify every request before you trust it. Use the **raw** body, not a parsed and re-serialized one.

```ts
import express from 'express'
import { Clickmails, WebhookVerificationError } from '@clickmails/sdk'

const clickmails = new Clickmails()
const app = express()

app.post('/webhooks/clickmails', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const event = await clickmails.webhooks.verify({
      payload: req.body, // Buffer
      headers: req.headers,
      secret: process.env.CLICKMAILS_WEBHOOK_SECRET!, // whsec_..., shown once when you create the endpoint
    })
    if (event.type === 'email.bounced') {
      // ...
    }
    res.sendStatus(200)
  } catch (error) {
    if (error instanceof WebhookVerificationError) return res.sendStatus(400)
    throw error
  }
})
```

Requests older than five minutes are rejected (`toleranceSeconds` changes that). Event ids are stable across
retries, so use `event.id` to ignore duplicates.

## Options

```ts
new Clickmails({
  apiKey,            // default: CLICKMAILS_API_KEY
  baseUrl,           // default: https://api.clickmails.cc
  maxRetries: 2,
  timeoutMs: 30_000,
  fetch,             // custom fetch
  headers: {},       // sent with every request
})
```

Every method also takes per request options: `{ idempotencyKey, signal, timeoutMs, maxRetries, headers }`.

## What the SDK covers

The SDK contains the operations an API key can call. Dashboard-only operations (projects, API keys, contacts,
campaigns, billing) are not part of it. New API key operations appear here automatically when the SDK is regenerated.

## Development

The client code in `src/generated` and `src/resources.gen.ts` is generated from `openapi.json`. Do not edit it.

```sh
npm run spec:pull                     # from the production API
npm run spec:pull -- ../api/dist/openapi.json
npm run generate
npm test
npm run build
```

## License

MIT
