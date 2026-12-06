// Copies the OpenAPI document into this repo. Usage:
//   npm run spec:pull                      from the staging API
//   npm run spec:pull -- <url or file>     from another source, for example ../api/dist/openapi.json
import { readFileSync, writeFileSync } from 'node:fs'

const source = process.argv[2] ?? process.env.SPEC_SOURCE ?? 'https://api-staging.clickmails.cc/openapi.json'
const text = /^https?:/.test(source) ? await (await fetch(source)).text() : readFileSync(source, 'utf8')
const spec = JSON.parse(text)
// the server url depends on where the file was fetched from; the SDK sets its own base URL
delete spec.servers
writeFileSync(new URL('../openapi.json', import.meta.url), JSON.stringify(spec, null, 2) + '\n')
console.log(`openapi.json: ${Object.keys(spec.paths).length} paths from ${source}`)
