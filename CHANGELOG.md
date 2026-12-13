# Changelog

## 0.2.0

- DNS records (`domains.listDnsRecords`) now have `priority` and `ttl`, and MX `value` no longer starts with the
  priority.
- DNS record `name` is now relative to your DNS zone (for example `_clickmails`), ready to paste into a DNS
  provider. The full host name is in the new `fqdn` field.

## 0.1.1

- Package renamed to `@clickmails/sdk`. Install with `npm install @clickmails/sdk`.

## 0.1.0

First release.

- `emails`: send, list (with auto paging), get, list events, cancel.
- `domains`: list, get, DNS records, verification state.
- `webhooks`: list endpoints and deliveries, and `verify()` for incoming request signatures.
- Automatic idempotency keys, retries with backoff, timeouts and typed errors.
