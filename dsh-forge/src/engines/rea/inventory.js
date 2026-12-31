const MAX_BYTES = 16 * 1024 * 1024
const MAX_ITEMS = 10000

function parse(input) {
  if (!(typeof input === 'string' || Buffer.isBuffer(input)) || Buffer.byteLength(input) > MAX_BYTES) {
    throw new Error('Expected a JSON document of at most 16 MiB')
  }
  const value = JSON.parse(input.toString())
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object')
  return value
}
const short = value => typeof value === 'string' && value.length <= 256 ? value : null

/** Inventory declarations in an npm package or lockfile. No dependencies are fetched. */
export function inspectLicenses(input) {
  const document = parse(input)
  const packages = document.packages && typeof document.packages === 'object' && !Array.isArray(document.packages)
    ? Object.entries(document.packages)
    : [['', document]]
  const entries = []
  for (const [path, item] of packages.slice(0, MAX_ITEMS)) {
    if (!item || typeof item !== 'object') continue
    const name = short(item.name) ?? short(path.split('node_modules/').at(-1)) ?? null
    if (!name) continue
    entries.push({ name, version: short(item.version), license: short(item.license) })
  }
  return { entries, complete: packages.length <= MAX_ITEMS,
    unknownLicenses: entries.filter(e => !e.license).length,
    limitations: ['Declarations only', 'License compatibility and attribution require independent review'] }
}

/** Summarize an authorized HAR without returning headers, bodies, paths or query strings. */
export function inspectHar(input) {
  const document = parse(input), entries = document.log?.entries
  if (!Array.isArray(entries)) throw new Error('HAR log.entries is required')
  const groups = new Map()
  let invalid = 0
  for (const entry of entries.slice(0, MAX_ITEMS)) {
    const method = entry?.request?.method, status = entry?.response?.status
    let url
    try { url = new URL(entry?.request?.url) } catch { invalid++; continue }
    if (!['http:', 'https:'].includes(url.protocol) || typeof method !== 'string' ||
        !/^[A-Z]{1,16}$/.test(method) || !Number.isInteger(status) || status < 0 || status > 599) {
      invalid++; continue
    }
    const mime = typeof entry.response?.content?.mimeType === 'string'
      ? entry.response.content.mimeType.split(';')[0].toLowerCase() : ''
    const contentType = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) && mime.length <= 128 ? mime : null
    const key = JSON.stringify([url.origin, method, status, contentType])
    const group = groups.get(key) ?? { origin: url.origin, method, status, contentType, count: 0 }
    group.count++
    groups.set(key, group)
  }
  return { groups: [...groups.values()], invalid, complete: entries.length <= MAX_ITEMS && invalid === 0,
    limitations: ['No request or response payloads retained', 'Only origin, method, status and content type are summarized'] }
}
