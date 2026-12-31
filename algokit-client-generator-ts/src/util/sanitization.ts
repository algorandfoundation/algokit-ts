import { GeneratorOptions } from '../client/generator-context'
import {
  getUniqueNames,
  isValidIdentifier,
  toCamelCaseIdentifier,
  toPreservedPropertyIdentifier,
  toPreservedTypeIdentifier,
  toPreservedVariableIdentifier,
  toSafePascalCaseTypeIdentifier,
  toSafeVariableIdentifier,
} from './identifier-naming'
import { PROTO, PROTO_DECLARATION, toLiteral, toSingleQuotedLiteral } from './source-escaping'

/** Renders an exact property or method name for use in generated types and objects */
export const renderPropertyIdentifier = (name: string) => {
  // Object literal properties named __proto__ set the prototype even when quoted, so a computed key is required
  if (name === PROTO) return PROTO_DECLARATION
  return isValidIdentifier(name) ? name : toLiteral(name)
}

/** Converts a list of raw property names to unique exact property names */
export const getUniquePropertyNames = (names: string[], sanitizer: Sanitizer) =>
  getUniqueNames(names, (name) => sanitizer.makeSafePropertyIdentifier(name))

/** Converts a list of raw struct names to unique sanitized type names */
export const getUniqueTypeNames = (names: string[], sanitizer: Sanitizer) =>
  getUniqueNames(names, (name) => sanitizer.makeSafeTypeIdentifier(name))

/** Converts a list of raw method names to unique exact method names */
export const getUniqueMethodNames = (names: string[], sanitizer: Sanitizer) =>
  getUniqueNames(names, (name) => sanitizer.makeSafeMethodIdentifier(name))

/** Converts a list of raw argument names to unique sanitized variable names */
export const getUniqueVariableNames = (names: string[], sanitizer: Sanitizer) =>
  getUniqueNames(names, (name) => sanitizer.makeSafeVariableIdentifier(name))

export interface Sanitizer {
  makeSafeTypeIdentifier(value: string, options?: { allowEmpty?: boolean }): string
  /** Returns the exact method name to declare; render it with `renderPropertyIdentifier` and access it via `getSafeMemberAccessor` */
  makeSafeMethodIdentifier(value: string): string
  makeSafeVariableIdentifier(value: string): string
  /** Returns the exact property name to declare; render it with `renderPropertyIdentifier` and access it via `getSafeMemberAccessor` */
  makeSafePropertyIdentifier(value: string): string
  /** Returns a complete string literal, including the enclosing quotes */
  makeSafeStringTypeLiteral(value: string): string
  /** Returns an accessor for the property with exactly the given name */
  getSafeMemberAccessor(value: string): string
  /** True if value can be emitted unquoted as a property name or dot accessor (reserved words are valid property names) */
  isValidIdentifier(value: string): boolean
}

const sharedSanitizer: Pick<Sanitizer, 'isValidIdentifier' | 'makeSafeStringTypeLiteral' | 'getSafeMemberAccessor'> = {
  isValidIdentifier,
  makeSafeStringTypeLiteral: toSingleQuotedLiteral,
  getSafeMemberAccessor: (value: string) => (isValidIdentifier(value) ? `.${value}` : `[${toSingleQuotedLiteral(value)}]`),
}

const defaultSanitizer: Sanitizer = {
  ...sharedSanitizer,
  makeSafePropertyIdentifier: toCamelCaseIdentifier,
  makeSafeTypeIdentifier: toSafePascalCaseTypeIdentifier,
  makeSafeMethodIdentifier: toCamelCaseIdentifier,
  makeSafeVariableIdentifier: toSafeVariableIdentifier,
}

const preservingSanitizer: Sanitizer = {
  ...sharedSanitizer,
  makeSafeMethodIdentifier: toPreservedPropertyIdentifier,
  makeSafePropertyIdentifier: toPreservedPropertyIdentifier,
  makeSafeTypeIdentifier: toPreservedTypeIdentifier,
  makeSafeVariableIdentifier: toPreservedVariableIdentifier,
}

export const getSanitizer = (options: GeneratorOptions) => (options.preserveNames ? preservingSanitizer : defaultSanitizer)
