import { getPropertyName, getUniqueNames, Sanitizer, toLiteral } from '../../util/sanitization'

export function getStateNames(
  sanitizer: Sanitizer,
  keys: Record<string, unknown>,
  maps: Record<string, unknown>,
): { keys: Record<string, string>; maps: Record<string, string> } {
  const rawKeyNames = Object.keys(keys)
  const rawMapNames = Object.keys(maps)
  const adjustedMapNames = rawMapNames.map((name) => (Object.prototype.hasOwnProperty.call(keys, name) ? `${name}Map` : name))
  const allNames = getUniqueNames([...rawKeyNames, ...adjustedMapNames], (name) =>
    getPropertyName(sanitizer.makeSafePropertyIdentifier(name)),
  )
  return {
    keys: Object.fromEntries(rawKeyNames.map((name, index) => [name, allNames[index]])),
    maps: Object.fromEntries(rawMapNames.map((name, index) => [name, allNames[rawKeyNames.length + index]])),
  }
}

export const renderPropertyIdentifier = (name: string, sanitizer: Sanitizer) => {
  // Object literal properties named __proto__ set the prototype even when quoted, so a computed key is required
  if (name === '__proto__') return "['__proto__']"
  return sanitizer.isSafeVariableIdentifier(name) ? name : toLiteral(name)
}
