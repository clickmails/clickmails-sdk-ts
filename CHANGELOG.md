# Changelog

## 0.1.0

First release.

- `emails`: send, list (with auto paging), get, list events, cancel.
- `domains`: list, get, DNS records, verification state.
- `webhooks`: list endpoints and deliveries, and `verify()` for incoming request signatures.
- Automatic idempotency keys, retries with backoff, timeouts and typed errors.
