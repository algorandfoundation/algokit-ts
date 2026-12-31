import algosdk, { ABIMethod } from 'algosdk'
import { Expand } from '@algorandfoundation/algokit-utils/types/expand'
import { Method } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { GeneratorContext } from '../generator-context'
import { getEquivalentType } from './get-equivalent-type'
import { getUniquePropertyNames, getUniqueVariableNames, renderPropertyIdentifier, Sanitizer } from '../../util/sanitization'

export type MethodArgMetadata = Expand<
  Omit<Method['args'][number], 'name'> & {
    name: string
    propertyName: string
    tupleName: string
    isOptional: boolean
    tsType: string
  }
>

export type MethodNames = {
  /** Exact method name used for declarations and accessors */
  safeName: string
  /** Exact method name rendered for a declaration */
  propertyName: string
  /** Dot or bracket accessor for the declared member */
  accessor: string
}

/** Resolves the exact name, declaration rendering and member accessor for a method signature */
export const getMethodNames = (
  ctx: Pick<GeneratorContext, 'methodSignatureToSafeMethodName' | 'sanitizer'>,
  methodSignature: string,
): MethodNames => {
  const safeName = ctx.methodSignatureToSafeMethodName[methodSignature]
  return {
    safeName,
    propertyName: renderPropertyIdentifier(safeName),
    accessor: ctx.sanitizer.getSafeMemberAccessor(safeName),
  }
}

/** Converts method arguments to their unique sanitized property names, using argN for unnamed arguments */
export const getMethodArgPropertyNames = (args: ReadonlyArray<{ name?: string }>, sanitizer: Sanitizer) =>
  getUniquePropertyNames(
    args.map((arg, index) => arg.name ?? `arg${index + 1}`),
    sanitizer,
  )

export function getMethodMetadata(method: Method, ctx: GeneratorContext) {
  const methodSig = new ABIMethod(method).getSignature()
  const uniqueName = ctx.methodSignatureToUniqueName[methodSig]

  let hasAppCallArgToTheRight = false
  const args = new Array<Expand<Omit<Method['args'][number], 'name'> & { name: string; isOptional: boolean; tsType: string }>>()
  const methodArgs = method.args ?? []

  for (let i = methodArgs.length - 1; i >= 0; i--) {
    const arg = methodArgs[i]

    args.push({
      ...arg,
      name: arg.name ?? `arg${i + 1}`,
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

  return { methodSig, uniqueName, argsMeta }
}
