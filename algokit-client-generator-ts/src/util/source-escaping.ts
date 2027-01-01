/**
 * Bidi controls can make generated code read differently from how it executes (Trojan Source), so they are always
 * written as escapes in generated literals and comments.
 */
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
/** U+2028/2029 are valid in JSON strings, but some parsers treat them as line terminators, which would end a string literal early */
const LINE_SEPARATORS = /[\u2028\u2029]/g
const escapeSourceCharacter = (char: string) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`

/** Replaces bidi control characters with their `\u` escapes */
export const escapeBidiControls = (value: string) => value.replace(BIDI_CONTROLS, escapeSourceCharacter)

/** Replaces unpaired UTF-16 surrogates with `\u` escapes so they cannot corrupt generated source */
export const escapeUnpairedSurrogates = (value: string) => {
  let result = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        result += value[i] + value[i + 1]
        i++
        continue
      }
      result += escapeSourceCharacter(value[i])
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      result += escapeSourceCharacter(value[i])
    } else {
      result += value[i]
    }
  }
  return result
}

/** Object literal property name which would set the prototype instead of defining an own property */
export const PROTO = '__proto__'

const escapeSourceString = (value: string) => escapeBidiControls(value).replace(LINE_SEPARATORS, escapeSourceCharacter)

/**
 * Serializes a value the same way `JSON.stringify` does, but emits `__proto__` object keys as computed
 * properties so they define own properties instead of setting the prototype. The substitution is done
 * structurally rather than by rewriting JSON output, so it cannot corrupt other keys or string values.
 */
const serializeLiteral = (value: unknown): string | undefined => {
  if (value === null) return 'null'

  switch (typeof value) {
    case 'string':
      return escapeSourceString(JSON.stringify(value))
    case 'number':
    case 'boolean':
      return JSON.stringify(value)
    case 'bigint':
      throw new TypeError('Do not know how to serialize a BigInt')
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined
  }

  if (Array.isArray(value)) {
    const items = Array.from(value, (item) => serializeLiteral(item) ?? 'null')
    return `[${items.join(',')}]`
  }

  const properties: string[] = []
  for (const key of Object.keys(value)) {
    const serializedValue = serializeLiteral((value as Record<string, unknown>)[key])
    if (serializedValue === undefined) continue
    // A quoted __proto__ property in an object literal sets the prototype instead of defining an own property,
    // so emit it as a computed key.
    const serializedKey = key === PROTO ? PROTO_DECLARATION : escapeSourceString(JSON.stringify(key))
    properties.push(`${serializedKey}:${serializedValue}`)
  }
  return `{${properties.join(',')}}`
}

/** Renders a value as a TypeScript literal. */
export const toLiteral = (value: unknown) => {
  const literal = serializeLiteral(value)
  if (literal === undefined) throw new TypeError(`Cannot serialize value of type ${typeof value} as a literal`)
  return literal
}

/** Same as `toLiteral`, but for a string in single quotes */
export const toSingleQuotedLiteral = (value: string) => `'${toLiteral(value).slice(1, -1).replaceAll("'", "\\'")}'`

/** Renders a property name as a computed string key, e.g. `['__proto__']` */
export const bracketPropertyKey = (name: string) => `[${toSingleQuotedLiteral(name)}]`

export const PROTO_DECLARATION = bracketPropertyKey(PROTO)
