import { DecIndent, DocumentParts, IncIndent, jsDoc, NewLine } from '../output/writer'
import { BARE_CALL, MethodIdentifier } from './helpers/get-call-config-summary'
import { GeneratorContext } from './generator-context'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { ABIMethod } from 'algosdk'

export function getCreateOnCompleteOptions(method: MethodIdentifier, app: Arc56Contract) {
  const validCreateOnCompletes =
    method === BARE_CALL ? app.bareActions.create : app.methods.find((m) => new ABIMethod(m).getSignature() === method)?.actions?.create
  const hasNoOp = validCreateOnCompletes?.includes('NoOp')
  const onCompleteType = validCreateOnCompletes
    ? `{onComplete${hasNoOp ? '?' : ''}: ${validCreateOnCompletes.map((oc) => `OnApplicationComplete.${oc}OC`).join(' | ')}}`
    : {}
  return {
    type: onCompleteType,
    isOptional: hasNoOp,
  }
}

export function getCallOnCompleteOptions(method: MethodIdentifier, app: Arc56Contract) {
  const validCallOnCompletes =
    method === BARE_CALL ? app.bareActions.call : app.methods.find((m) => new ABIMethod(m).getSignature() === method)?.actions?.call
  const hasNoOp = validCallOnCompletes?.includes('NoOp')
  const onCompleteType = validCallOnCompletes
    ? `{onComplete${hasNoOp ? '?' : ''}: ${validCallOnCompletes.map((oc) => `OnApplicationComplete.${oc}OC`).join(' | ')}}`
    : {}
  return {
    type: onCompleteType,
    isOptional: hasNoOp,
  }
}

export function* deployTypes({ app, name, callConfig, sanitizer, methodSignatureToUniqueName }: GeneratorContext): DocumentParts {
  function* emitCallParamLines(
    methods: MethodIdentifier[],
    getBareLine: (method: MethodIdentifier) => string,
    getNonBareSuffix: (method: MethodIdentifier) => string = () => '',
  ) {
    for (const method of methods) {
      if (method === BARE_CALL) {
        yield getBareLine(method)
        continue
      }
      const methodSigSafe = sanitizer.makeSafeStringTypeLiteral(method)
      const uniqueName = methodSignatureToUniqueName[method]
      const suffix = getNonBareSuffix(method)
      if (uniqueName !== method) {
        const methodName = sanitizer.makeSafeStringTypeLiteral(uniqueName)
        yield `| Expand<CallParams<${name}Args['obj'][${methodSigSafe}] | ${name}Args['tuple'][${methodSigSafe}]> & {method: ${methodName}}${suffix}>`
      }
      yield `| Expand<CallParams<${name}Args['obj'][${methodSigSafe}] | ${name}Args['tuple'][${methodSigSafe}]> & {method: ${methodSigSafe}}${suffix}>`
    }
  }

  if (callConfig.createMethods.length > 0) {
    yield* jsDoc('Defines supported create method params for this smart contract')
    yield `export type ${name}CreateCallParams =`
    yield IncIndent
    yield* emitCallParamLines(
      callConfig.createMethods,
      (method) => `| Expand<AppClientBareCallParams & {method?: never} & ${getCreateOnCompleteOptions(method, app).type} & CreateSchema>`,
      (method) => ` & ${getCreateOnCompleteOptions(method, app).type} & CreateSchema`,
    )
    yield DecIndent
  }
  if (callConfig.updateMethods.length > 0) {
    yield* jsDoc('Defines supported update method params for this smart contract')
    yield `export type ${name}UpdateCallParams =`
    yield IncIndent
    yield* emitCallParamLines(callConfig.updateMethods, () => `| Expand<AppClientBareCallParams> & {method?: never}`)
    yield DecIndent
  }

  if (callConfig.deleteMethods.length > 0) {
    yield* jsDoc('Defines supported delete method params for this smart contract')
    yield `export type ${name}DeleteCallParams =`
    yield IncIndent
    yield* emitCallParamLines(callConfig.deleteMethods, () => `| Expand<AppClientBareCallParams> & {method?: never}`)
    yield DecIndent
  }

  yield* jsDoc('Defines arguments required for the deploy method.')
  yield `export type ${name}DeployParams = Expand<Omit<AppFactoryDeployParams, 'createParams' | 'updateParams' | 'deleteParams'> & {`
  yield IncIndent
  if (callConfig.createMethods.length) {
    yield* jsDoc(
      'Create transaction parameters to use if a create needs to be issued as part of deployment; use `method` to define ABI call (if available) or leave out for a bare call (if available)',
    )
    yield `createParams?: ${name}CreateCallParams`
  }
  if (callConfig.updateMethods.length) {
    yield* jsDoc(
      'Update transaction parameters to use if a create needs to be issued as part of deployment; use `method` to define ABI call (if available) or leave out for a bare call (if available)',
    )
    yield `updateParams?: ${name}UpdateCallParams`
  }
  if (callConfig.deleteMethods.length) {
    yield* jsDoc(
      'Delete transaction parameters to use if a create needs to be issued as part of deployment; use `method` to define ABI call (if available) or leave out for a bare call (if available)',
    )
    yield `deleteParams?: ${name}DeleteCallParams`
  }
  yield DecIndent
  yield `}>`
  yield NewLine
}
