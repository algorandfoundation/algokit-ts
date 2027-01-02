import { CallConfigSummary, getCallConfigSummary } from './helpers/get-call-config-summary'
import { getSanitizer, getUniqueMethodNames, getUniqueTypeNames, Sanitizer } from '../util/sanitization'
import { assertUsableIdentifierName } from '../util/identifier-naming'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { ABIMethod } from 'algosdk'

const GenerateMode = {
  FULL: 'full',
  MINIMAL: 'minimal',
} as const
export type GenerateMode = (typeof GenerateMode)[keyof typeof GenerateMode]
export const generateModes = Object.values(GenerateMode)

export type GeneratorContext = {
  app: Arc56Contract
  name: string
  callConfig: CallConfigSummary
  /** Raw method names keyed by method signature; overloaded method names use the ABI signature */
  methodSignatureToRawUniqueName: Record<string, string>
  /** Unique sanitized method names keyed by method signature */
  methodSignatureToSanitizedMethodName: Record<string, string>
  /** Unique sanitized type names keyed by raw struct name */
  structNameToSafeName: Record<string, string>
  sanitizer: Sanitizer
  mode: GenerateMode
}

export type GeneratorOptions = {
  preserveNames: boolean
  mode: GenerateMode
}

export const createGeneratorContext = (app: Arc56Contract, options: GeneratorOptions): GeneratorContext => {
  const sanitizer = getSanitizer(options)
  // Validate raw method names before overloads replace them with ABI signatures
  if (!options.preserveNames) {
    for (const method of app.methods) {
      assertUsableIdentifierName(method.name)
    }
  }
  const methodSignatures = app.methods.map((method) => new ABIMethod(method).getSignature())
  const methodSignatureToRawUniqueName = app.methods.reduce(
    (acc, method, index) => {
      const signature = methodSignatures[index]
      acc[signature] = app.methods.some((other) => other.name === method.name && other !== method) ? signature : method.name
      return acc
    },
    {} as Record<string, string>,
  )
  const sanitizedMethodNames = getUniqueMethodNames(
    methodSignatures.map((signature) => methodSignatureToRawUniqueName[signature]),
    sanitizer,
  )
  const structNames = Object.keys(app.structs)
  const uniqueStructNames = getUniqueTypeNames(structNames, sanitizer)

  return {
    sanitizer,
    app,
    name: sanitizer.makeSafeTypeIdentifier(app.name, { allowEmpty: true }),
    callConfig: getCallConfigSummary(app),
    methodSignatureToRawUniqueName,
    methodSignatureToSanitizedMethodName: Object.fromEntries(
      methodSignatures.map((signature, index) => [signature, sanitizedMethodNames[index]]),
    ),
    structNameToSafeName: Object.fromEntries(structNames.map((name, index) => [name, uniqueStructNames[index]])),
    mode: options.mode,
  }
}
