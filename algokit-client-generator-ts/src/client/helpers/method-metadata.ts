import algosdk, { ABIMethod } from 'algosdk'
import { Expand } from '@algorandfoundation/algokit-utils/types/expand'
import { Method } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { GeneratorContext } from '../generator-context'
import { getEquivalentType } from './get-equivalent-type'
import { getUniquePropertyNames, getUniqueVariableNames, renderMethodIdentifier, Sanitizer } from '../../util/sanitization'

type MethodArgBase = Expand<
  Omit<Method['args'][number], 'name'> & {
    name: string
    isOptional: boolean
    tsType: string
  }
>

export type MethodArgMetadata = Expand<
  MethodArgBase & {
    propertyName: string
    tupleName: string
  }
>

export type MethodNames = {
  /** Method name rendered for a declaration */
  declarationName: string
  /** Dot or bracket accessor for the declared member */
  accessor: string
}

/** Resolves the declaration rendering and member accessor for a method signature */
export const getMethodNames = (
  ctx: Pick<GeneratorContext, 'methodSignatureToSanitizedMethodName' | 'sanitizer'>,
  methodSignature: string,
): MethodNames => {
  const sanitizedName = ctx.methodSignatureToSanitizedMethodName[methodSignature]
  return {
    declarationName: renderMethodIdentifier(sanitizedName),
    accessor: ctx.sanitizer.getSafeMemberAccessor(sanitizedName),
  }
}

const defaultArgName = (index: number) => `arg${index + 1}`

/** Converts method arguments to their unique sanitized property names, using argN for unnamed arguments */
export const getMethodArgPropertyNames = (args: ReadonlyArray<{ name?: string }>, sanitizer: Sanitizer) =>
  getUniquePropertyNames(
    args.map((arg, index) => arg.name ?? defaultArgName(index)),
    sanitizer,
  )

export function getMethodMetadata(method: Method, ctx: GeneratorContext) {
  const methodSig = new ABIMethod(method).getSignature()
  const rawUniqueName = ctx.methodSignatureToRawUniqueName[methodSig]

  let hasAppCallArgToTheRight = false
  const args = new Array<MethodArgBase>()
  const methodArgs = method.args ?? []

  for (let i = methodArgs.length - 1; i >= 0; i--) {
    const arg = methodArgs[i]

    args.push({
      ...arg,
      name: arg.name ?? defaultArgName(i),
      isOptional: !!arg.defaultValue || (hasAppCallArgToTheRight && algosdk.abiTypeIsTransaction(arg.type)),
      tsType: getEquivalentType(arg.struct ?? arg.type, 'input', ctx),
    })

    if (
      !hasAppCallArgToTheRight &&
      algosdk.abiTypeIsTransaction(arg.type) &&
      [algosdk.ABITransactionType.appl, algosdk.ABITransactionType.any].includes(arg.type)
    ) {
      hasAppCallArgToTheRight = true
    }
  }
  args.reverse()

  const rawNames = args.map((arg) => arg.name)
  const propertyNames = getMethodArgPropertyNames(args, ctx.sanitizer)
  const tupleNames = getUniqueVariableNames(rawNames, ctx.sanitizer)
  const argsMeta: MethodArgMetadata[] = args.map((arg, index) => ({
    ...arg,
    propertyName: propertyNames[index],
    tupleName: tupleNames[index],
  }))

  return { methodSig, rawUniqueName, argsMeta }
}
