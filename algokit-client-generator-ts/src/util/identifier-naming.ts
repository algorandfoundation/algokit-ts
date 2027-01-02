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

/** True if value is a valid, NFKC-normalized TypeScript identifier, even if it is a reserved word */
export const isValidIdentifier = (value: string): boolean => {
  if (!value || normalizeIdentifier(value) !== value) return false
  const chars = [...value]
  return isIdentifierStart(chars[0]) && chars.slice(1).every(isIdentifierContinue)
}

/** True if value is a valid, NFKC-normalized TypeScript identifier and not a reserved word */
export const isSafeVariableIdentifier = (value: string): boolean => isValidIdentifier(value) && !isReservedName(value)

const hasUsableIdentifierCharacters = (normalized: string) => [...normalized].some(isIdentifierContinue)

const invalidNameError = (value: string) =>
  new Error(`Invalid app spec: name ${JSON.stringify(value)} has no characters that can be used in an identifier`)

/** Rejects a name that has no characters usable in an identifier */
export const assertUsableIdentifierName = (value: string): void => {
  if (!hasUsableIdentifierCharacters(normalizeIdentifier(value))) throw invalidNameError(value)
}

/**
 * NFKC-normalizes value and replaces each run of characters which can't continue an identifier with an underscore.
 * Names without any usable characters are rejected, unless `allowEmpty` is set.
 */
const normalizeAndReplaceInvalid = (
  value: string,
  { allowEmpty = false }: { allowEmpty?: boolean } = {},
): { normalized: string; replaced: string } => {
  const normalized = normalizeIdentifier(value)
  if (!hasUsableIdentifierCharacters(normalized)) {
    if (allowEmpty) return { normalized, replaced: '' }
    throw invalidNameError(value)
  }
  let replaced = ''
  let inInvalidRun = false
  for (const char of normalized) {
    if (isIdentifierContinue(char)) {
      inInvalidRun = false
      replaced += char
    } else if (!inInvalidRun) {
      inInvalidRun = true
      replaced += '_'
    }
  }
  return { normalized, replaced }
}

const ensureIdentifierStart = (value: string): string => {
  const chars = [...value]
  if (chars.length === 0) return value
  return isIdentifierStart(chars[0]) ? value : `_${value}`
}

const avoidReservedWord = (value: string): string => (isReservedName(value) ? `${value}_` : value)

const avoidReservedTypeName = (value: string): string => (RESERVED_TYPE_NAMES.has(value) ? `${value}_` : avoidReservedWord(value))

/** Converts a value to a valid TypeScript variable identifier without changing the casing of valid characters, suffixing reserved words with an underscore */
export const toPreservedVariableIdentifier = (value: string): string => {
  if (isSafeVariableIdentifier(value)) return value
  if (!hasUsableIdentifierCharacters(normalizeIdentifier(value))) return '_'
  const { replaced } = normalizeAndReplaceInvalid(value)
  return avoidReservedWord(ensureIdentifierStart(replaced))
}

type CharacterClass = 'upper' | 'lower' | 'digit' | 'other' | 'separator'

/** Splits a value into words, with boundaries at separators and transitions between casing */
const getParts = (value: string): string[] => {
  const chars = [...value]
  const classes: CharacterClass[] = []
  for (const char of chars) {
    if (char === '_' || char === '$' || !isIdentifierContinue(char)) {
      classes.push('separator')
    } else if (UPPERCASE_LETTER.test(char)) {
      classes.push('upper')
    } else if (LOWERCASE_LETTER.test(char)) {
      classes.push('lower')
    } else if (DIGIT.test(char)) {
      classes.push('digit')
    } else if (MARK.test(char)) {
      // Combining marks stay attached to the character they modify
      const previous = classes[classes.length - 1]
      classes.push(previous === undefined || previous === 'separator' ? 'other' : previous)
    } else {
      classes.push('other')
    }
  }

  const parts: string[] = []
  let start = -1
  for (let index = 0; index < classes.length; index++) {
    const current = classes[index]
    if (current === 'separator') {
      if (start !== -1) {
        parts.push(chars.slice(start, index).join(''))
        start = -1
      }
      continue
    }
    if (start === -1) {
      start = index
      continue
    }
    const previous = classes[index - 1]
    const next = classes[index + 1]
    // Split before an uppercase letter which follows a lowercase letter or digit, or starts a new word in an
    // uppercase run (XMLHttp -> XML + Http). Digits otherwise stay attached to the preceding word, matching change-case.
    const startsNewWord =
      (current === 'upper' && (previous === 'lower' || previous === 'digit')) ||
      (current === 'upper' && previous === 'upper' && next === 'lower')
    if (startsNewWord) {
      parts.push(chars.slice(start, index).join(''))
      start = index
    }
  }
  if (start !== -1) {
    parts.push(chars.slice(start).join(''))
  }
  return parts
}

const capitalizeWord = (word: string) => {
  const chars = [...word]
  if (chars.length === 0) return ''
  return `${chars[0].toUpperCase()}${chars.slice(1).join('').toLowerCase()}`
}

const getLeadingUnderscorePrefix = (normalized: string, replaced: string) =>
  normalized.startsWith('_') ? (/^_+/.exec(replaced)?.[0] ?? '') : ''

type Casing = 'camel' | 'pascal'

const transformParts = (value: string, prefix: string, casing: Casing): string => {
  const words = getParts(value.slice(prefix.length))
  return (
    prefix +
    words
      .map((word, index) => {
        if (casing === 'camel' && index === 0) return word.toLowerCase()
        if (index > 0 && /^[0-9]$/.test([...word][0] ?? '')) {
          const chars = [...word]
          return `_${chars[0]}${chars.slice(1).join('').toLowerCase()}`
        }
        return capitalizeWord(word)
      })
      .join('')
  )
}

const camelCaseIdentifier = (value: string, prefix: string) => transformParts(value, prefix, 'camel')
const pascalCaseIdentifier = (value: string, prefix: string) => transformParts(value, prefix, 'pascal')

const toCasedIdentifier = (value: string, casing: Casing, options?: { allowEmpty?: boolean }): string => {
  const { normalized, replaced } = normalizeAndReplaceInvalid(value, options)
  if (replaced === '') return ''
  const prefix = getLeadingUnderscorePrefix(normalized, replaced)
  const result = (casing === 'camel' ? camelCaseIdentifier : pascalCaseIdentifier)(replaced, prefix)
  return ensureIdentifierStart(normalizeIdentifier(result === '' ? '_' : result))
}

/** Converts a value to a camelCase TypeScript identifier; reserved words are valid property and method names, so they are not suffixed */
export const toCamelCaseIdentifier = (value: string) => toCasedIdentifier(value, 'camel')

export const toSafeVariableIdentifier = (value: string) => avoidReservedWord(toCamelCaseIdentifier(value))

export const toSafePascalCaseTypeIdentifier = (value: string, options?: { allowEmpty?: boolean }) => {
  const result = toCasedIdentifier(value, 'pascal', options)
  return result === '' ? '' : avoidReservedTypeName(result)
}

export const toPreservedTypeIdentifier = (value: string, options?: { allowEmpty?: boolean }) => {
  if (!hasUsableIdentifierCharacters(normalizeIdentifier(value))) return options?.allowEmpty ? '' : '_'
  const { replaced } = normalizeAndReplaceInvalid(value, options)
  if (replaced === '') return ''
  return avoidReservedTypeName(ensureIdentifierStart(replaced))
}

/**
 * Converts a list of raw names to unique safe names. Names which are already safe identifiers are kept unchanged
 * and take precedence over converted names, which get a numeric suffix if they collide.
 */
export const getUniqueNames = (names: string[], getBaseName: (name: string) => string): string[] => {
  const entries = names.map((raw) => ({ raw, base: getBaseName(raw) }))
  const used = new Set<string>()
  const result = new Array<string | undefined>(names.length)

  entries.forEach(({ raw, base }, index) => {
    if (raw === base && isValidIdentifier(raw) && !used.has(base)) {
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
