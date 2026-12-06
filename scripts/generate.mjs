// Builds src/generated from openapi.json. Only operations an API key can call are part of the SDK:
// dashboard-only routes (session login) are useless to server code and stay out.
import { createClient } from '@hey-api/openapi-ts'
import { writeResources } from './resources.mjs'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const spec = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'))
const methods = ['get', 'post', 'put', 'patch', 'delete']

for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of methods) {
        const op = item[method]
        if (op && !op.security?.some((s) => 'ApiKey' in s)) delete item[method]
    }
    if (!methods.some((m) => item[m])) delete spec.paths[path]
}

// keep only the schemas that remain reachable
const refs = (value, found = new Set()) => {
    if (Array.isArray(value)) value.forEach((v) => refs(v, found))
    else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
            if (k === '$ref' && typeof v === 'string') found.add(v.split('/').pop())
            else refs(v, found)
        }
    }
    return found
}
const keep = refs({ paths: spec.paths, webhooks: spec.webhooks })
for (let grew = true; grew; ) {
    grew = false
    for (const name of [...keep]) for (const r of refs(spec.components.schemas[name] ?? {})) if (!keep.has(r)) (keep.add(r), (grew = true))
}
for (const name of Object.keys(spec.components.schemas)) if (!keep.has(name)) delete spec.components.schemas[name]
spec.tags = spec.tags.filter((t) => Object.values(spec.paths).some((p) => methods.some((m) => p[m]?.tags?.includes(t.name))))

rmSync(new URL('../.tmp', import.meta.url), { recursive: true, force: true })
mkdirSync(new URL('../.tmp', import.meta.url), { recursive: true })
const input = new URL('../.tmp/sdk-openapi.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
writeFileSync(input, JSON.stringify(spec))

await createClient({
    input,
    output: { path: 'src/generated', clean: true },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', { name: '@hey-api/sdk', operations: { strategy: 'flat' } }],
})
writeResources(spec, new URL('../src/resources.gen.ts', import.meta.url))
console.log(`generated ${Object.values(spec.paths).reduce((n, p) => n + methods.filter((m) => p[m]).length, 0)} operations`)

