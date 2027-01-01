import { GeneratorOptions } from '../client/generator-context'
import {
  assertUsableIdentifierName,
  getUniqueNames,
  isValidIdentifier,
  toCamelCaseIdentifier,
  toPreservedTypeIdentifier,
  toPreservedVariableIdentifier,
  toSafePascalCaseTypeIdentifier,
  toSafeVariableIdentifier,
} from './identifier-naming'
import { bracketPropertyKey, PROTO, PROTO_DECLARATION, toLiteral, toSingleQuotedLiteral } from './source-escaping'

/** Renders an exact property or method name for use in generated types and objects */
export const renderPropertyIdentifier = (name: string) => {
  // Object literal properties named __proto__ set the prototype even when quoted, so a computed key is required
  if (name === PROTO) return PROTO_DECLARATION
  return isValidIdentifier(name) ? name : toLiteral(name)
}

const GRAMMAR_SPECIAL_METHOD_NAMES: ReadonlySet<string> = new Set([PROTO, 'constructor', 'new', 'prototype'])

/**
 * Renders an exact method name for use in declarations. Grammar-special names are emitted as computed keys so
 * they remain ordinary methods rather than constructors, construct signatures or prototype setters.
 */
export const renderMethodIdentifier = (name: string) => {
  if (GRAMMAR_SPECIAL_METHOD_NAMES.has(name)) return bracketPropertyKey(name)
  return renderPropertyIdentifier(name)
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
  /** Returns the exact method name to declare; render it with `renderMethodIdentifier` and access it via `getSafeMemberAccessor` */
  makeSafeMethodIdentifier(value: string): string
  makeSafeVariableIdentifier(value: string): string
  /** Returns the exact property name to declare; render it with `renderPropertyIdentifier` and access it via `getSafeMemberAccessor` */
  makeSafePropertyIdentifier(value: string): string
  /** Returns a complete string literal, including the enclosing quotes */
  makeSafeStringTypeLiteral(value: string): string
  /** Returns an accessor for the property with exactly the given name */
  getSafeMemberAccessor(value: string): string
}

const sharedSanitizer: Pick<Sanitizer, 'makeSafeStringTypeLiteral' | 'getSafeMemberAccessor'> = {
  makeSafeStringTypeLiteral: toSingleQuotedLiteral,
  getSafeMemberAccessor: (value: string) =>
    isValidIdentifier(value) && !(value in Object.prototype) ? `.${value}` : bracketPropertyKey(value),
}

const defaultSanitizer: Sanitizer = {
  ...sharedSanitizer,
  makeSafePropertyIdentifier: toCamelCaseIdentifier,
  makeSafeTypeIdentifier: toSafePascalCaseTypeIdentifier,
  makeSafeMethodIdentifier: toCamelCaseIdentifier,
  makeSafeVariableIdentifier: toSafeVariableIdentifier,
}

/** Validates an exact method or property name being preserved, returning it unchanged */
const validatePreservedIdentifier = (value: string) => {
  assertUsableIdentifierName(value)
  return value
}

const preservingSanitizer: Sanitizer = {
  ...sharedSanitizer,
  makeSafeMethodIdentifier: validatePreservedIdentifier,
  makeSafePropertyIdentifier: validatePreservedIdentifier,
  makeSafeTypeIdentifier: toPreservedTypeIdentifier,
  makeSafeVariableIdentifier: toPreservedVariableIdentifier,
}

export const getSanitizer = (options: GeneratorOptions) => (options.preserveNames ? preservingSanitizer : defaultSanitizer)
