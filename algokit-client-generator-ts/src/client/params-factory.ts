import { DecIndent, DecIndentAndCloseBlock, DocumentParts, IncIndent, indent, jsDoc, NewLine } from '../output/writer'
import { GeneratorContext } from './generator-context'
import { BARE_CALL, MethodList } from './helpers/get-call-config-summary'
import { getCreateOnCompleteOptions } from './deploy-types'
import { Sanitizer } from '../util/sanitization'
import { Method } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { ABIMethod } from 'algosdk'
import { getMethodArgPropertyNames, getMethodNames } from './helpers/method-metadata'

export function* paramsFactory(ctx: GeneratorContext): DocumentParts {
  const asObject = usesObjectParamsFactory(ctx)
  yield* jsDoc(`Exposes methods for constructing \`AppClient\` params objects for ABI calls to the ${ctx.name} smart contract`)
  yield `${asObject ? `export const ${ctx.name}ParamsFactory = {` : `export abstract class ${ctx.name}ParamsFactory {`}`
  yield IncIndent

  yield* opMethods(ctx, asObject)

  for (const method of ctx.app.methods) {
    yield* callFactoryMethod(ctx, method, asObject)
  }

  yield DecIndent

  yield '}'
}

/** A class cannot declare a static method named `prototype`, so fall back to an object with the same API */
const usesObjectParamsFactory = (ctx: GeneratorContext) =>
  Object.entries(ctx.methodSignatureToSanitizedMethodName).some(
    ([signature, name]) => ctx.callConfig.callMethods.includes(signature) && name === 'prototype',
  )

function* opMethods(ctx: GeneratorContext, asObject: boolean): DocumentParts {
  const { app, callConfig } = ctx

  if (ctx.mode === 'full') {
    yield* operationMethod(ctx, {
      description: `Constructs create ABI call params for the ${app.name} smart contract`,
      methods: callConfig.createMethods,
      verb: 'create',
      includeCompilation: true,
      asObject,
    })
    yield* operationMethod(ctx, {
      description: `Constructs update ABI call params for the ${app.name} smart contract`,
      methods: callConfig.updateMethods,
      verb: 'update',
      includeCompilation: true,
      asObject,
    })
    yield* operationMethod(ctx, {
      description: `Constructs delete ABI call params for the ${app.name} smart contract`,
      methods: callConfig.deleteMethods,
      verb: 'delete',
      asObject,
    })
  }
  yield* operationMethod(ctx, {
    description: `Constructs opt-in ABI call params for the ${app.name} smart contract`,
    methods: callConfig.optInMethods,
    verb: 'optIn',
    asObject,
  })
  yield* operationMethod(ctx, {
    description: `Constructs close out ABI call params for the ${app.name} smart contract`,
    methods: callConfig.closeOutMethods,
    verb: 'closeOut',
    asObject,
  })
}

function* operationMethod(
  ctx: GeneratorContext,
  {
    description,
    methods,
    verb,
    includeCompilation = false,
    asObject,
  }: {
    description: string
    methods: MethodList
    verb: 'create' | 'update' | 'optIn' | 'closeOut' | 'delete'
    includeCompilation?: boolean
    asObject: boolean
  },
): DocumentParts {
  const { app, methodSignatureToRawUniqueName, sanitizer, name } = ctx
  if (methods.length > 0 && methods.some((m) => m !== BARE_CALL)) {
    yield* jsDoc(`Gets available ${verb} ABI call param factories`)
    yield `${asObject ? '' : 'static '}get ${verb}() {`
    yield IncIndent
    yield `return {`
    yield IncIndent

    if (['create', 'update', 'delete'].includes(verb)) {
      yield `_resolveByMethod<TParams extends ${ctx.name}${verb[0].toUpperCase()}${verb.substring(1)}CallParams & {method: string}>(params: TParams) {`
      yield IncIndent
      yield `switch(params.method) {`
      yield IncIndent

      for (const methodSig of methods) {
        if (methodSig === BARE_CALL) continue

        const rawName = methodSignatureToRawUniqueName[methodSig]
        if (rawName !== methodSig) {
          yield `case ${sanitizer.makeSafeStringTypeLiteral(rawName)}:`
        }
        yield `case ${sanitizer.makeSafeStringTypeLiteral(methodSig)}:`
        yield* indent(`return ${ctx.name}ParamsFactory.${verb}${getMethodNames(ctx, methodSig).accessor}(params)`)
      }
      yield DecIndentAndCloseBlock

      // Ordinarily we'd pop in the params.method value, but we can't here since it knows at compile time the type of params.method is never
      yield `throw new Error(\`Unknown ' + verb + ' method\`)`
      yield DecIndent
      yield '},'
      yield NewLine
    }

    for (const methodSig of methods) {
      const onComplete = verb === 'create' ? getCreateOnCompleteOptions(methodSig, app) : undefined
      if (methodSig !== BARE_CALL) {
        const method = app.methods.find((m) => new ABIMethod(m).getSignature() === methodSig)!
        yield* jsDoc({
          description: `${description} using the ${methodSig} ABI method`,
          params: {
            params: `Parameters for the call`,
          },
          returns: 'An `AppClientMethodCallParams` object for the call',
        })
        yield* factoryMethod({
          staticMethod: false,
          sanitizer,
          name: getMethodNames(ctx, methodSig).declarationName,
          signature: methodSig,
          args: method.args,
          additionalParamTypes: `${includeCompilation ? ' & AppClientCompilationParams' : ''}${
            onComplete?.type ? ` & ${onComplete.type}` : ''
          }`,
          contractName: name,
        })
      }
    }
    yield DecIndentAndCloseBlock
    if (asObject) {
      yield DecIndent
      yield '},'
      yield NewLine
    } else {
      yield DecIndentAndCloseBlock
      yield NewLine
    }
  }
}

function* callFactoryMethod(ctx: GeneratorContext, method: Method, asObject: boolean) {
  const { callConfig, sanitizer, name } = ctx
  const methodSignature = new ABIMethod(method).getSignature()
  if (!callConfig.callMethods.includes(methodSignature)) return

  yield* jsDoc({
    description: `Constructs a no op call for the ${methodSignature} ABI method`,
    abiDescription: method.desc,
    params: {
      params: `Parameters for the call`,
    },
    returns: 'An `AppClientMethodCallParams` object for the call',
  })
  yield* factoryMethod({
    staticMethod: !asObject,
    sanitizer,
    name: getMethodNames(ctx, methodSignature).declarationName,
    signature: methodSignature,
    args: method.args,
    additionalParamTypes: ' & CallOnComplete',
    contractName: name,
  })
}

function* factoryMethod(m: {
  staticMethod: boolean
  name?: string
  signature: string
  args: Array<{ name?: string }>
  additionalParamTypes?: string
  sanitizer: Sanitizer
  contractName: string
}) {
  const { staticMethod, name, signature, args, additionalParamTypes, sanitizer, contractName } = m
  const methodSigSafe = sanitizer.makeSafeStringTypeLiteral(signature)
  const argPropertyNames = getMethodArgPropertyNames(args, sanitizer)
  yield `${staticMethod ? 'static ' : ''}${name}(params: CallParams<${contractName}Args['obj'][${methodSigSafe}] | ${contractName}Args['tuple'][${methodSigSafe}]>${additionalParamTypes}): AppClientMethodCallParams${additionalParamTypes} {`
  yield IncIndent
  yield `return {`
  yield IncIndent
  yield '...params,'
  yield `method: ${methodSigSafe} as const,`
  yield `args: Array.isArray(params.args) ? params.args : [${args
    .map((_, i) => `params.args${sanitizer.getSafeMemberAccessor(argPropertyNames[i])}`)
    .join(', ')}],`
  yield DecIndent
  yield '}'
  yield DecIndent
  yield `}${staticMethod ? '' : ','}`
}
