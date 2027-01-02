import { pascalCase } from 'change-case'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { ABIMethod } from 'algosdk'
import { boom } from '../../util/boom'

export const BARE_CALL = Symbol('bare')

export type MethodIdentifier = string | typeof BARE_CALL

export type MethodList = Array<MethodIdentifier>

const ON_COMPLETES = ['NoOp', 'OptIn', 'CloseOut', 'ClearState', 'UpdateApplication', 'DeleteApplication'] as const

export type OnComplete = (typeof ON_COMPLETES)[number]

export type Actions = {
  create: Extract<OnComplete, 'NoOp' | 'OptIn' | 'DeleteApplication'>[]
  call: OnComplete[]
}

export type CallConfigSummary = {
  createMethods: MethodList
  callMethods: MethodList
  deleteMethods: MethodList
  updateMethods: MethodList
  optInMethods: MethodList
  closeOutMethods: MethodList
}
export const getCallConfigSummary = (app: Arc56Contract) => {
  const result: CallConfigSummary = {
    createMethods: [],
    callMethods: [],
    deleteMethods: [],
    updateMethods: [],
    optInMethods: [],
    closeOutMethods: [],
  }
  if (app.bareActions) {
    addToConfig(result, BARE_CALL, app.bareActions)
  }
  if (app.methods) {
    for (const m of app.methods) {
      if (m.actions) {
        addToConfig(result, new ABIMethod(m).getSignature(), m.actions)
      }
    }
  }
  return result
}

export const getCreateOnComplete = (app: Arc56Contract, method: MethodIdentifier) => {
  const actions = method === BARE_CALL ? app.bareActions : app.methods?.find((m) => m.name === method)?.actions
  if (!actions) {
    return ''
  }
  const hasNoOp = actions.create.includes('NoOp')
  return `{ onCompleteAction${hasNoOp ? '?' : ''}: ${getCreateOnCompleteTypes(actions)} }`
}

const getCreateOnCompleteTypes = (config: Actions) => {
  return config.create.map((oc) => `'${oc}' | OnApplicationComplete.${pascalCase(oc)}OC`).join(' | ')
}

/** Actions are emitted as code, so must be known values even if the spec hasn't been validated against the schema */
const assertKnownActions = (method: MethodIdentifier, config: Actions) => {
  for (const action of [...(config.create ?? []), ...(config.call ?? [])]) {
    if (!ON_COMPLETES.includes(action)) {
      boom(
        `Unknown on-complete action ${JSON.stringify(action)} for ${method === BARE_CALL ? 'bare calls' : `method ${method}`}. Expected one of: ${ON_COMPLETES.join(', ')}`,
      )
    }
  }
}

const addToConfig = (result: CallConfigSummary, method: MethodIdentifier, config: Actions) => {
  assertKnownActions(method, config)
  if (hasCall(config, 'NoOp')) {
    result.callMethods.push(method)
  }
  if (
    hasCreate(config, 'NoOp') ||
    hasCreate(config, 'OptIn') ||
    hasCreate(config, 'CloseOut') ||
    hasCreate(config, 'UpdateApplication') ||
    hasCreate(config, 'DeleteApplication')
  ) {
    result.createMethods.push(method)
  }
  if (hasCall(config, 'DeleteApplication')) {
    result.deleteMethods.push(method)
  }
  if (hasCall(config, 'UpdateApplication')) {
    result.updateMethods.push(method)
  }
  if (hasCall(config, 'OptIn')) {
    result.optInMethods.push(method)
  }
  if (hasCall(config, 'CloseOut')) {
    result.closeOutMethods.push(method)
  }
}

const hasCall = (config: Actions | undefined, action: OnComplete) => {
  return config?.call.includes(action)
}
const hasCreate = (config: Actions | undefined, action: OnComplete) => {
  return (config?.create as OnComplete[]).includes(action)
}
