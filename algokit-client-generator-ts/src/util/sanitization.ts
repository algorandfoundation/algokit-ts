import { camelCase, pascalCase } from 'change-case'
import { GeneratorOptions } from '../client/generator-context'

const replaceInvalidWithUnderscore = (value: string) => value.replace(/[^a-z0-9_$]+/gi, '_')

/**
 * Renders a value as a TypeScript literal.
 * U+2028/2029 are valid in JSON strings, but some parsers treat them as line terminators, which would end a string literal early.
 */
export const toLiteral = (value: unknown) =>
  JSON.stringify(value).replace(/[\u2028\u2029]/g, (char) => (char === '\u2028' ? '\\u2028' : '\\u2029'))

/** Same as `toLiteral`, but for a string in single quotes */
const toSingleQuotedLiteral = (value: string) => `'${toLiteral(value).slice(1, -1).replaceAll("'", "\\'")}'`

/** Gets the name of the property defined by the result of `makeSafePropertyIdentifier` or `makeSafeMethodIdentifier`, which may be a quoted literal */
export const getPropertyName = (identifier: string): string => (identifier.startsWith('"') ? JSON.parse(identifier) : identifier)

export interface Sanitizer {
  makeSafeTypeIdentifier(value: string): string
  makeSafeMethodIdentifier(value: string): string
  makeSafeVariableIdentifier(value: string): string
  makeSafePropertyIdentifier(value: string): string
  /** Returns a complete string literal, including the enclosing quotes */
  makeSafeStringTypeLiteral(value: string): string
  /** Returns an accessor for the property with exactly the given name; use `getPropertyName` first if you have a safe identifier */
  getSafeMemberAccessor(value: string): string
  isSafeVariableIdentifier(value: string): boolean
}

const defaultSanitiser: Sanitizer = {
  makeSafePropertyIdentifier(value: string) {
    const options = value.startsWith('_') ? { prefixCharacters: '_' } : {}
    return camelCase(replaceInvalidWithUnderscore(value), options)
  },
  makeSafeTypeIdentifier(value: string) {
    const options = value.startsWith('_') ? { prefixCharacters: '_' } : {}
    return pascalCase(replaceInvalidWithUnderscore(value), options)
  },
  makeSafeMethodIdentifier(value: string) {
    const options = value.startsWith('_') ? { prefixCharacters: '_' } : {}
    return camelCase(replaceInvalidWithUnderscore(value), options)
  },
  isSafeVariableIdentifier(value: string) {
    return /^[a-z$_][a-z0-9_$]*$/i.test(value)
  },
  makeSafeVariableIdentifier(value: string) {
    const options = value.startsWith('_') ? { prefixCharacters: '_' } : {}
    return camelCase(replaceInvalidWithUnderscore(value), options)
  },
  makeSafeStringTypeLiteral(value: string): string {
    return toSingleQuotedLiteral(value)
  },
  getSafeMemberAccessor(value: string): string {
    return this.isSafeVariableIdentifier(value) ? `.${value}` : `[${this.makeSafeStringTypeLiteral(value)}]`
  },
}

const preservingSanitiser: Sanitizer = {
  isSafeVariableIdentifier(value: string): boolean {
    return /^[a-z$_][a-z0-9_$]*$/i.test(value)
  },
  makeSafeMethodIdentifier(value: string): string {
    return this.isSafeVariableIdentifier(value) ? value : toLiteral(value)
  },
  makeSafePropertyIdentifier(value: string): string {
    return this.isSafeVariableIdentifier(value) ? value : toLiteral(value)
  },
  makeSafeTypeIdentifier(value: string): string {
    return replaceInvalidWithUnderscore(value)
  },
  makeSafeVariableIdentifier(value: string): string {
    return replaceInvalidWithUnderscore(value)
  },
  makeSafeStringTypeLiteral(value: string): string {
    return toSingleQuotedLiteral(value)
  },
  getSafeMemberAccessor(value: string): string {
    return this.isSafeVariableIdentifier(value) ? `.${value}` : `[${this.makeSafeStringTypeLiteral(value)}]`
  },
}

export const getSanitizer = (options: GeneratorOptions) => (options.preserveNames ? preservingSanitiser : defaultSanitiser)
