import { GeneratorOptions } from '../client/generator-context'

const IDENTIFIER_START = /^[\p{ID_Start}$_]$/u
const IDENTIFIER_CONTINUE = /^[\p{ID_Continue}$\u200c\u200d]$/u
const UPPERCASE_LETTER = /^[\p{Lu}\p{Lt}]$/u
const LOWERCASE_LETTER = /^\p{Ll}$/u
const DIGIT = /^\p{Nd}$/u
const MARK = /^\p{M}$/u

// ECMAScript reserved words (including the strict mode / module reserved words)
const RESERVED_WORDS: ReadonlySet<string> = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export extends false finally for function if import in ' +
    'instanceof new null return super switch this throw true try typeof var void while with ' +
    'implements interface let package private protected public static yield await'
  ).split(' '),
)

/** Names of built-in types and type operators, which can't be used as the name of a type alias */
const RESERVED_TYPE_NAMES: ReadonlySet<string> = new Set(
  'any as bigint boolean infer keyof never number object readonly string symbol undefined unique unknown'.split(' '),
)

const isIdentifierStart = (char: string) => IDENTIFIER_START.test(char)
const isIdentifierContinue = (char: string) => IDENTIFIER_CONTINUE.test(char)
const isReservedName = (value: string) => RESERVED_WORDS.has(value)

const normalizeIdentifier = (value: string) => value.normalize('NFKC')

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

/** Renders a value as a TypeScript literal. */
export const toLiteral = (value: unknown) => escapeBidiControls(JSON.stringify(value)).replace(LINE_SEPARATORS, escapeSourceCharacter)

const PROTO = '__proto__'
const PROTO_DECLARATION = `['${PROTO}']`

/** Same as `toLiteral`, but for a string in single quotes */
const toSingleQuotedLiteral = (value: string) => `'${toLiteral(value).slice(1, -1).replaceAll("'", "\\'")}'`

/** Gets the name of the property defined by the result of `makeSafePropertyIdentifier` or `makeSafeMethodIdentifier`, which may be a quoted or computed literal */
const getPropertyName = (identifier: string): string => {
  if (identifier.startsWith('"')) return JSON.parse(identifier)
  if (identifier === PROTO_DECLARATION) return PROTO
  return identifier
}

/** Renders a property name for use in generated types and objects, using a computed key for `__proto__` */
export const renderPropertyIdentifier = (name: string, sanitizer: Sanitizer) => {
  // Object literal properties named __proto__ set the prototype even when quoted, so a computed key is required
  if (name === PROTO) return PROTO_DECLARATION
  return sanitizer.isSafeVariableIdentifier(name) ? name : sanitizer.makeSafeStringTypeLiteral(name)
}

/** Returns a member accessor for an identifier returned by `makeSafePropertyIdentifier` or `makeSafeMethodIdentifier` */
export const getSafeMemberAccessorForIdentifier = (sanitizer: Sanitizer, identifier: string) =>
  sanitizer.getSafeMemberAccessor(getPropertyName(identifier))

/** True if value is a valid, NFKC-normalized TypeScript identifier, even if it is a reserved word */
export const isSafeVariableIdentifier = (value: string): boolean => {
  if (!value || normalizeIdentifier(value) !== value) return false
  const chars = [...value]
  return isIdentifierStart(chars[0]) && chars.slice(1).every(isIdentifierContinue)
}

/** True if value is a valid, NFKC-normalized TypeScript identifier and not a reserved word */
export const isSafeIdentifier = (value: string): boolean => isSafeVariableIdentifier(value) && !isReservedName(value)

const hasUsableIdentifierCharacters = (normalized: string) => [...normalized].some(isIdentifierContinue)

const invalidNameError = (value: string) =>
  new Error(`Invalid app spec: name ${JSON.stringify(value)} has no characters that can be used in an identifier`)

/**
 * NFKC-normalizes value and replaces each run of characters which can't continue an identifier with an underscore.
 * Names without any usable characters are rejected, unless `allowEmpty` is set.
 */
const replaceInvalidWithUnderscore = (value: string, { allowEmpty = false }: { allowEmpty?: boolean } = {}): string => {
  const normalized = normalizeIdentifier(value)
  if (!hasUsableIdentifierCharacters(normalized)) {
    if (allowEmpty) return ''
    throw invalidNameError(value)
  }
  let result = ''
  let inInvalidRun = false
  for (const char of normalized) {
    if (isIdentifierContinue(char)) {
      inInvalidRun = false
      result += char
    } else if (!inInvalidRun) {
      inInvalidRun = true
      result += '_'
    }
  }
  return result
}

const ensureIdentifierStart = (value: string): string => {
  const chars = [...value]
  if (chars.length === 0) return value
  return isIdentifierStart(chars[0]) ? value : `_${value}`
}

const avoidReservedWord = (value: string): string => (isReservedName(value) ? `${value}_` : value)

const avoidReservedTypeName = (value: string): string => (RESERVED_TYPE_NAMES.has(value) ? `${value}_` : avoidReservedWord(value))

/** Converts a string to an NFKC-normalized, safe TypeScript identifier, suffixing reserved words with an underscore */
export const toSafeIdentifier = (value: string): string => {
  if (isSafeIdentifier(value)) return value
  const safeValue = ensureIdentifierStart(replaceInvalidWithUnderscore(value))
  return avoidReservedWord(safeValue)
}

const PARTS_PATTERN = /UL+|[DU]+(?=UL)|[DU]{2,}|[LD]{2,}|O+|[ULD]/g

/** Splits a value into words, with boundaries at separators and transitions between casing */
const getParts = (value: string): string[] => {
  const chars = [...value]
  const classes: string[] = []
  for (const char of chars) {
    if (char === '_' || char === '$' || !isIdentifierContinue(char)) {
      classes.push('_')
    } else if (UPPERCASE_LETTER.test(char)) {
      classes.push('U')
    } else if (LOWERCASE_LETTER.test(char)) {
      classes.push('L')
    } else if (DIGIT.test(char)) {
      classes.push('D')
    } else if (MARK.test(char)) {
      const previous = classes[classes.length - 1]
      classes.push(previous === 'U' || previous === 'L' || previous === 'O' ? previous : 'O')
    } else {
      classes.push('O')
    }
  }
  return [...classes.join('').matchAll(PARTS_PATTERN)].map((match) => chars.slice(match.index, match.index + match[0].length).join(''))
}

const capitalizeWord = (word: string) => {
  const chars = [...word]
  if (chars.length === 0) return ''
  return `${chars[0].toUpperCase()}${chars.slice(1).join('').toLowerCase()}`
}

const transformParts = (value: string, preserveLeadingUnderscore: boolean, pascal: boolean): string => {
  const prefix = preserveLeadingUnderscore ? (/^_+/.exec(value)?.[0] ?? '') : ''
  const words = getParts(value.slice(prefix.length))
  return (
    prefix +
    words
      .map((word, index) => {
        if (!pascal && index === 0) return word.toLowerCase()
        if (index > 0 && /^[0-9]$/.test([...word][0] ?? '')) {
          const chars = [...word]
          return `_${chars[0]}${chars.slice(1).join('').toLowerCase()}`
        }
        return capitalizeWord(word)
      })
      .join('')
  )
}

const camelCaseIdentifier = (value: string, preserveLeadingUnderscore: boolean) => transformParts(value, preserveLeadingUnderscore, false)

const pascalCaseIdentifier = (value: string, preserveLeadingUnderscore: boolean) => transformParts(value, preserveLeadingUnderscore, true)

/**
 * Converts a list of raw names to unique safe names. Names which are already safe identifiers are kept unchanged
 * and take precedence over converted names, which get a numeric suffix if they collide.
 */
const getUniqueNames = (names: string[], getBaseName: (name: string) => string): string[] => {
  const entries = names.map((raw) => ({ raw, base: getBaseName(raw) }))
  const used = new Set<string>()
  const result = new Array<string | undefined>(names.length)

  entries.forEach(({ raw, base }, index) => {
    if (raw === base && isSafeVariableIdentifier(raw)) {
      used.add(base)
      result[index] = base
    }
  })

  entries.forEach(({ base }, index) => {
    if (result[index] !== undefined) return
    let unique = base
    let suffix = 0
    while (used.has(unique)) {
      suffix += 1
      unique = `${base}${suffix}`
    }
    used.add(unique)
    result[index] = unique
  })

  return result as string[]
}

/** Converts a list of raw property names to unique sanitized names */
export const getUniquePropertyNames = (names: string[], sanitizer: Sanitizer) =>
  getUniqueNames(names, (name) => getPropertyName(sanitizer.makeSafePropertyIdentifier(name)))

export interface Sanitizer {
  makeSafeTypeIdentifier(value: string, options?: { allowEmpty?: boolean }): string
  makeSafeMethodIdentifier(value: string): string
  makeSafeVariableIdentifier(value: string): string
  makeSafePropertyIdentifier(value: string): string
  /** Returns a complete string literal, including the enclosing quotes */
  makeSafeStringTypeLiteral(value: string): string
  /** Returns an accessor for the property with exactly the given name; use `getSafeMemberAccessorForIdentifier` if you have a sanitized identifier */
  getSafeMemberAccessor(value: string): string
  isSafeVariableIdentifier(value: string): boolean
}

const toSafeCamelCaseIdentifier = (value: string) => {
  const normalized = normalizeIdentifier(value)
  const replaced = replaceInvalidWithUnderscore(value)
  const result = camelCaseIdentifier(replaced, normalized.startsWith('_'))
  return ensureIdentifierStart(result === '' ? '_' : result)
}

const toSafePascalCaseTypeIdentifier = (value: string, options?: { allowEmpty?: boolean }) => {
  const normalized = normalizeIdentifier(value)
  const replaced = replaceInvalidWithUnderscore(value, options)
  if (replaced === '') return ''
  const result = pascalCaseIdentifier(replaced, normalized.startsWith('_'))
  return avoidReservedTypeName(ensureIdentifierStart(result === '' ? '_' : result))
}

const toPreservedPropertyIdentifier = (value: string) => {
  if (isSafeVariableIdentifier(value)) return value === PROTO ? PROTO_DECLARATION : value
  if (!hasUsableIdentifierCharacters(normalizeIdentifier(value))) throw invalidNameError(value)
  return toLiteral(value)
}

const toPreservedTypeIdentifier = (value: string, options?: { allowEmpty?: boolean }) => {
  const replaced = replaceInvalidWithUnderscore(value, options)
  if (replaced === '') return ''
  return avoidReservedTypeName(ensureIdentifierStart(replaced))
}

const sharedSanitiser: Pick<Sanitizer, 'isSafeVariableIdentifier' | 'makeSafeStringTypeLiteral' | 'getSafeMemberAccessor'> = {
  isSafeVariableIdentifier,
  makeSafeStringTypeLiteral: toSingleQuotedLiteral,
  getSafeMemberAccessor: (value: string) => (isSafeVariableIdentifier(value) ? `.${value}` : `[${toSingleQuotedLiteral(value)}]`),
}

const defaultSanitiser: Sanitizer = {
  ...sharedSanitiser,
  makeSafePropertyIdentifier: toSafeCamelCaseIdentifier,
  makeSafeTypeIdentifier: toSafePascalCaseTypeIdentifier,
  makeSafeMethodIdentifier: toSafeCamelCaseIdentifier,
  makeSafeVariableIdentifier: (value: string) => avoidReservedWord(toSafeCamelCaseIdentifier(value)),
}

const preservingSanitiser: Sanitizer = {
  ...sharedSanitiser,
  makeSafeMethodIdentifier: toPreservedPropertyIdentifier,
  makeSafePropertyIdentifier: toPreservedPropertyIdentifier,
  makeSafeTypeIdentifier: toPreservedTypeIdentifier,
  makeSafeVariableIdentifier: toSafeIdentifier,
}

export const getSanitizer = (options: GeneratorOptions) => (options.preserveNames ? preservingSanitiser : defaultSanitiser)
