import { getUniquePropertyNames, Sanitizer } from '../../util/sanitization'

export function getStateNames(
  sanitizer: Sanitizer,
  keys: Record<string, unknown>,
  maps: Record<string, unknown>,
): { keys: Record<string, string>; maps: Record<string, string> } {
  const rawKeyNames = Object.keys(keys)
  const rawMapNames = Object.keys(maps)
  const adjustedMapNames = rawMapNames.map((name) => (Object.prototype.hasOwnProperty.call(keys, name) ? `${name}Map` : name))
  const allNames = getUniquePropertyNames([...rawKeyNames, ...adjustedMapNames], sanitizer)
  return {
    keys: Object.fromEntries(rawKeyNames.map((name, index) => [name, allNames[index]])),
    maps: Object.fromEntries(rawMapNames.map((name, index) => [name, allNames[rawKeyNames.length + index]])),
  }
}
