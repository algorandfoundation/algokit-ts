import { getUniquePropertyNames, Sanitizer } from '../../util/sanitization'

export function getStateNames(
  sanitizer: Sanitizer,
  keys: Record<string, unknown>,
  maps: Record<string, unknown>,
): { keys: Record<string, string>; maps: Record<string, string> } {
  const entries = [
    ...Object.keys(keys).map((raw) => ({ kind: 'key' as const, raw, adjusted: raw })),
    ...Object.keys(maps).map((raw) => ({
      kind: 'map' as const,
      raw,
      adjusted: Object.prototype.hasOwnProperty.call(keys, raw) ? `${raw}Map` : raw,
    })),
  ]
  const uniqueNames = getUniquePropertyNames(
    entries.map((entry) => entry.adjusted),
    sanitizer,
  )
  const keyEntries: Array<[string, string]> = []
  const mapEntries: Array<[string, string]> = []
  entries.forEach(({ kind, raw }, index) => {
    const target = kind === 'key' ? keyEntries : mapEntries
    target.push([raw, uniqueNames[index]])
  })
  return { keys: Object.fromEntries(keyEntries), maps: Object.fromEntries(mapEntries) }
}
