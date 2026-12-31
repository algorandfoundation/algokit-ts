import { ABIMethod } from 'algosdk'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { Arc56Contract, Method } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { validateApplicationJson } from '../schema/load'
import { toLiteral } from '../util/source-escaping'
import { generateClient, optionCombinations, transpileClient } from './generation-helpers'

const payloads = [
  '*/ pwned() /*',
  '*/\npwned()\n/*',
  '\npwned()\n',
  '\rpwned()\r',
  '\r\npwned()\r\n',
  '\u2028pwned()\u2028',
  '\u2029pwned()\u2029',
  `'; pwned(); '`,
  `"; pwned(); "`,
  `\\'; pwned(); //`,
  `\\"; pwned(); //`,
  `']; pwned(); //`,
  `"]; pwned(); //`,
  ': string }; pwned(); type X = { x',
  '`; ${pwned()}; `',
  '\\',
  '"',
  // Unicode payloads which would become syntax if normalized without escaping/filtering
  '\uff0a\uff0fpwned()\uff0f\uff0a', // fullwidth */pwned()/*
  '\uff02\uff1b pwned()\uff1b\uff02', // fullwidth "; pwned(); "
  '\uff07\uff1b pwned()\uff1b\uff07', // fullwidth '; pwned(); '
  '\uff08\uff1bpwned()\uff09', // fullwidth (;pwned())
  '\uff50\uff57\uff4e\uff45\uff44\uff08\uff09', // fullwidth pwned()
  'p\u0301w\u0327ned()', // combining marks in an identifier
  '\u0301pwned()', // leading combining mark
  '\u202epwned()\u202c', // bidi override/terminate
  '\u2066pwned()\u2069', // bidi isolate
  '\ud800pwned()', // lone high surrogate
  '\udc00pwned()', // lone low surrogate
  '\uff3f\uff3f\uff50\uff52\uff4f\uff54\uff4f\uff3f\uff3f', // fullwidth __proto__
]

const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/

test('toLiteral emits __proto__ object keys as computed properties', () => {
  const value = JSON.parse('{"__proto__":{"x":1},"nested":{"__proto__":[1,2]}}') as { nested: object }
  const literal = toLiteral(value)
  expect(literal).toContain("['__proto__']:")
  const evaluated = new Function(`return (${literal})`)() as { nested: object }
  expect(Object.getPrototypeOf(evaluated)).toBe(Object.prototype)
  expect(Object.getOwnPropertyDescriptor(evaluated, '__proto__')?.value).toEqual({ x: 1 })
  expect(Object.getPrototypeOf(evaluated.nested)).toBe(Object.prototype)
  expect(Object.getOwnPropertyDescriptor(evaluated.nested, '__proto__')?.value).toEqual([1, 2])
})

test('toLiteral emits keys containing __proto__ without corrupting string literals or allowing injection', () => {
  const dangerousKey = 'a"__proto__'
  const payload = ':1}; sandbox.pwned = true; //'
  const value = {
    [dangerousKey]: payload,
    'benign__proto__': 3,
    nested: { ['"__proto__']: payload },
  }
  const literal = toLiteral(value)
  expect(literal).toContain('"a\\"__proto__"')

  const sandbox = { pwned: false }
  const evaluated = new Function('sandbox', `return (${literal})`)(sandbox) as Record<string, unknown>
  expect(sandbox.pwned).toBe(false)
  expect(evaluated[dangerousKey]).toBe(payload)
  expect(evaluated['benign__proto__']).toBe(3)
  expect((evaluated.nested as Record<string, unknown>)['"__proto__']).toBe(payload)
  expect(Object.getPrototypeOf(evaluated)).toBe(Object.prototype)
})

function hasLoneSurrogate(value: string) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++
        continue
      }
      return true
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true
  }
  return false
}

/** Builds a spec with the payload in every free-text field */
function buildSpec(payload: string): Arc56Contract {
  const s = (label: string) => `${payload}${label}${payload}`
  const struct = s('struct')

  const method = (name: string, overrides: Partial<Method> = {}): Method => ({
    name: s(name),
    desc: s('methodDesc'),
    args: [
      { type: '(uint64,(uint64))', struct, name: s('structArg'), desc: s('argDesc') },
      { type: 'uint64', name: s('defaultArg'), defaultValue: { source: 'literal', data: s('data'), type: s('type') } },
    ],
    returns: { type: '(uint64,(uint64))', struct, desc: s('returnDesc') },
    actions: { create: [], call: ['NoOp'] },
    events: [{ name: s('event'), desc: s('eventDesc'), args: [{ type: 'uint64', name: s('eventArg'), desc: s('eventArgDesc') }] }],
    recommendations: { accounts: [s('account')] },
    ...overrides,
  })
  const storage = (type: string) => ({
    keys: {
      [s(`${type}Key`)]: { key: s('key'), keyType: 'AVMString', valueType: 'AVMUint64', desc: s('keyDesc') },
      [s(`${type}Bytes`)]: { key: s('key'), keyType: 'AVMString', valueType: 'AVMBytes', desc: s('keyDesc') },
      [s(`${type}Struct`)]: { key: s('key'), keyType: 'AVMString', valueType: struct, desc: s('keyDesc') },
    },
    maps: {
      [s(`${type}Map`)]: { keyType: struct, valueType: struct, prefix: s('prefix'), desc: s('mapDesc') },
      // Shares its name with a key
      [s(`${type}Key`)]: { keyType: 'AVMString', valueType: 'uint64', desc: s('mapDesc') },
    },
  })
  const [global, local, box] = ['global', 'local', 'box'].map(storage)
  const programInfo = { pcOffsetMethod: 'none' as const, sourceInfo: [{ pc: [1], errorMessage: s('error'), source: s('source') }] }

  const spec = {
    arcs: [56],
    name: s('app'),
    desc: s('appDesc'),
    structs: {
      [struct]: [
        { name: s('field'), type: 'uint64' },
        { name: s('nestedField'), type: [{ name: s('innerField'), type: 'uint64' }] },
      ],
      [s('outerStruct')]: [{ name: s('structField'), type: struct }],
    },
    methods: [
      method('call'),
      method('readonly', { readonly: true }),
      method('noArgs', { args: [], returns: { type: 'void', desc: s('returnDesc') } }),
      method('overloaded'),
      method('overloaded', { args: [{ type: 'string', name: s('stringArg') }] }),
      method('lifecycle', {
        actions: { create: ['NoOp', 'OptIn'], call: ['OptIn', 'CloseOut', 'UpdateApplication', 'DeleteApplication'] },
      }),
    ],
    state: {
      schema: { global: { ints: 1, bytes: 1 }, local: { ints: 1, bytes: 1 } },
      keys: { global: global.keys, local: local.keys, box: box.keys },
      maps: { global: global.maps, local: local.maps, box: box.maps },
    },
    bareActions: { create: ['NoOp'], call: ['NoOp', 'OptIn', 'CloseOut', 'UpdateApplication', 'DeleteApplication'] },
    templateVariables: { [s('template')]: { type: 'uint64', value: s('value') }, [s('structTemplate')]: { type: struct } },
    scratchVariables: { [s('scratch')]: { slot: 1, type: s('type') } },
    networks: { [s('network')]: { appID: 1 } },
    source: { approval: s('approval'), clear: s('clear') },
    byteCode: { approval: s('approval'), clear: s('clear') },
    sourceInfo: { approval: programInfo, clear: programInfo },
    events: [{ name: s('event'), desc: s('eventDesc'), args: [] }],
  } satisfies Arc56Contract
  return validateApplicationJson(spec, 'spec.json')
}

function parse(code: string) {
  const { syntaxErrors, outputText } = transpileClient(code)

  const nodeKinds: string[] = []
  const identifiers = new Set<string>()
  const visit = (node: ts.Node) => {
    nodeKinds.push(ts.SyntaxKind[node.kind])
    if (ts.isIdentifier(node)) identifiers.add(node.text)
    ts.forEachChild(node, visit)
  }
  const sourceFile = ts.createSourceFile('client.ts', code, ts.ScriptTarget.Latest)
  visit(sourceFile)
  const statements = sourceFile.statements.map((statement) => ts.SyntaxKind[statement.kind])

  return { syntaxErrors, statements, nodeKinds, identifiers, outputText }
}

/** Finds lines in JSDoc blocks which don't start with ` *` after the indentation */
function getMalformedJsDocLines(code: string) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, code)
  const malformed: string[] = []
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token !== ts.SyntaxKind.MultiLineCommentTrivia || !scanner.getTokenText().startsWith('/**')) continue
    const [, ...lines] = scanner.getTokenText().split('\n')
    malformed.push(...lines.filter((line) => !/^(?: {2})* \*/.test(line)))
  }
  return malformed
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Runs a generated client with its imports stubbed */
function load(outputText: string) {
  class AppClient {}
  const stubs = {
    AppClient,
    AppFactory: class {},
    getABIStructFromABITuple: (_: unknown, struct: unknown) => struct,
    encodeAddress: () => '',
  }
  const exports: Record<string, any> = {}
  new Function('require', 'exports', outputText)(() => stubs, exports)
  return { exports, AppClient }
}

describe.each(optionCombinations)('When generating a $mode client from a hostile spec with preserveNames $preserveNames', (options) => {
  // Has the same shape as the hostile specs, and also needs its names to be quoted
  const benign = parse(generateClient(buildSpec(' x'), options))

  test.each(payloads.map((payload) => [JSON.stringify(payload), payload]))('%s cannot inject code', (_, payload) => {
    const code = generateClient(buildSpec(payload), options)
    const hostile = parse(code)

    expect(code).not.toMatch(/[\r\u2028\u2029]/)
    expect(code).not.toMatch(BIDI_CONTROLS)
    expect(hasLoneSurrogate(code)).toBe(false)
    expect(getMalformedJsDocLines(code)).toEqual([])

    expect(hostile.syntaxErrors).toEqual([])
    expect(hostile.identifiers).not.toContain('pwned')
    expect(hostile.statements).toEqual(benign.statements)
    // Every node is the same kind as in the benign client, so the payload can only have changed the text of names and literals
    expect(hostile.nodeKinds).toEqual(benign.nodeKinds)
  })

  test.each(payloads.map((payload) => [JSON.stringify(payload), payload]))('%s keeps its value at runtime', async (_, payload) => {
    const spec = buildSpec(payload)
    const { exports: generated, AppClient } = load(parse(generateClient(spec, options)).outputText)
    const find = (suffix: string) => Object.entries(generated).find(([name]) => name.endsWith(suffix))![1]
    const { APP_SPEC } = generated

    // The embedded spec only differs by the documented field name conversion and the parts which are stripped
    expect(APP_SPEC.name).toBe(spec.name)
    expect(APP_SPEC.methods).toEqual(spec.methods)
    expect(APP_SPEC.state).toEqual(spec.state)
    expect(Object.keys(APP_SPEC.structs)).toEqual(Object.keys(spec.structs))
    if (options.preserveNames) expect(APP_SPEC.structs).toEqual(spec.structs)
    if (options.mode === 'full') expect(APP_SPEC.templateVariables).toEqual(spec.templateVariables)

    const fromTuple = Object.keys(generated).filter((name) => name.endsWith('FromTuple'))
    expect(fromTuple.map((name) => generated[name]([]))).toEqual(Object.values(APP_SPEC.structs))

    // Every method accessor must find its params factory, which must pass on the original signature
    const identity = (value: unknown) => value
    const storage = (type: 'global' | 'local' | 'box') => ({
      getAll: async () => Object.fromEntries(Object.keys(spec.state.keys[type]).map((name) => [name, name])),
      getValue: async (name: string) => name,
      getMap: async (name: string) => name,
      getMapValue: async (name: string) => name,
    })
    const Client = find('Client')
    const client = new Client(
      Object.assign(new AppClient(), {
        params: { call: identity, optIn: identity, closeOut: identity, update: identity, delete: identity },
        state: { global: storage('global'), local: () => storage('local'), box: storage('box') },
      }),
    )
    const signature = (m: Method) => new ABIMethod(m).getSignature()
    const callArgs = { args: new Proxy({}, { get: (_target, name) => name }) }
    const callAll = (methods: Record<string, any>) =>
      Object.entries(methods)
        .filter(([, value]) => typeof value === 'function')
        .filter(([name]) => !['bare', 'clearState', '_resolveByMethod'].includes(name))
        .map(([, call]) => call(callArgs))

    const noOps = spec.methods.filter((m) => m.actions.call.includes('NoOp'))
    const lifecycle = spec.methods.filter((m) => m.actions.call.includes('OptIn'))
    const calls = callAll(client.params)
    expect(calls.map((c) => c.method)).toEqual(noOps.map(signature))
    if (options.preserveNames) expect(calls.map((c) => c.args)).toEqual(noOps.map((m) => m.args.map((a) => a.name)))
    for (const verb of ['optIn', 'closeOut', ...(options.mode === 'full' ? ['update', 'delete'] : [])]) {
      expect(callAll(client.params[verb]).map((c) => c.method)).toEqual(lifecycle.map(signature))
    }
    if (options.mode === 'full') {
      const { create } = find('ParamsFactory')
      for (const method of [lifecycle[0].name, signature(lifecycle[0])]) {
        expect(create._resolveByMethod({ ...callArgs, method }).method).toBe(signature(lifecycle[0]))
      }
    }

    // State accessors must use the original key and map names
    for (const type of ['global', 'local', 'box'] as const) {
      const { getAll, ...accessors } = type === 'local' ? client.state.local('') : client.state[type]
      const keys = Object.keys(spec.state.keys[type])
      const maps = Object.keys(spec.state.maps[type])
      const unwrap = (value: any) => (typeof value === 'object' ? value.asByteArray() : value)

      const all = await getAll()
      expect(Object.values(all).map(unwrap)).toEqual(keys)
      expect(Object.keys(accessors).slice(0, keys.length)).toEqual(Object.keys(all))

      const [keyAccessors, mapAccessors] = [
        Object.values<any>(accessors).slice(0, keys.length),
        Object.values<any>(accessors).slice(keys.length),
      ]
      expect((await Promise.all(keyAccessors.map((get) => get()))).map(unwrap)).toEqual(keys)
      expect(await Promise.all(mapAccessors.map((map) => map.getMap()))).toEqual(maps)
      expect(await Promise.all(mapAccessors.map((map) => map.value('')))).toEqual(maps)
    }
  })
})

describe.each(optionCombinations)(
  'When generating a $mode client from an unvalidated spec with preserveNames $preserveNames',
  (options) => {
    const hostileAction = 'NoOpOC} = (globalThis.pwned = 1, {}) as any as {x: OnApplicationComplete.NoOp' as 'NoOp'

    test.each<[string, (spec: Arc56Contract) => void]>([
      ['methods.actions.call', (spec) => spec.methods[0].actions.call.push(hostileAction)],
      ['methods.actions.create', (spec) => spec.methods[0].actions.create.push(hostileAction)],
      ['bareActions.call', (spec) => spec.bareActions.call.push(hostileAction)],
      ['bareActions.create', (spec) => spec.bareActions.create.push(hostileAction)],
    ])('an unknown on-complete action in %s is rejected', (_, inject) => {
      const spec = buildSpec('')
      inject(spec)
      expect(() => generateClient(spec, options)).toThrow('Unknown on-complete action "NoOpOC}')
    })

    // Types are only ever emitted via the parsed ABI type
    const hostileType = 'uint64; pwned()'
    test.each<[string, (spec: Arc56Contract) => void]>([
      ['an argument', (spec) => (spec.methods[0].args[0].type = hostileType)],
      ['an argument struct', (spec) => (spec.methods[0].args[0].struct = hostileType)],
      ['a return value', (spec) => (spec.methods[0].returns.type = hostileType)],
      ['a return value struct', (spec) => (spec.methods[0].returns.struct = hostileType)],
      ['a struct field', (spec) => (spec.structs.struct[0].type = hostileType)],
      ['a state key', (spec) => (spec.state.keys.global.globalKey.valueType = hostileType)],
      ['map keys', (spec) => (spec.state.maps.box.boxMap.keyType = hostileType)],
      ['map values', (spec) => (spec.state.maps.box.boxMap.valueType = hostileType)],
    ])('an invalid type for %s is rejected', (_, inject) => {
      const spec = buildSpec('')
      inject(spec)
      expect(() => generateClient(spec, options)).toThrow('; pwned()')
    })
  },
)

test('An invalid type for a template variable is rejected', () => {
  const spec = buildSpec('')
  spec.templateVariables!.template.type = 'uint64; pwned()'
  expect(() => generateClient(spec, { mode: 'full', preserveNames: false })).toThrow('; pwned()')
})

const fullwidthProto = '\uff3f\uff3f\uff50\uff52\uff4f\uff54\uff4f\uff3f\uff3f'

function makeProtoSpec(protoName: string): Arc56Contract {
  return {
    arcs: [],
    name: 'ProtoTest',
    structs: {
      S: [
        { name: protoName, type: 'uint64' },
        { name: 'value', type: 'uint64' },
      ],
    },
    methods: [
      {
        name: protoName,
        args: [],
        returns: { type: 'void' },
        actions: { create: [], call: ['NoOp'] },
      },
    ],
    state: {
      schema: { global: { ints: 1, bytes: 0 }, local: { ints: 0, bytes: 0 } },
      keys: { global: { [protoName]: { keyType: 'AVMString', valueType: 'AVMUint64', key: 'YQ==' } }, local: {}, box: {} },
      maps: { global: {}, local: {}, box: {} },
    },
    bareActions: { create: ['NoOp'], call: [] },
  }
}

describe.each([
  [JSON.stringify(fullwidthProto), fullwidthProto, '__proto'],
  ["'__proto__'", '__proto__', '__proto'],
] as const)('proto names %s', (_, protoName, defaultExpectedName) => {
  test.each([true, false])('are emitted safely with preserveNames %s', async (preserveNames) => {
    const spec = makeProtoSpec(protoName)
    const code = generateClient(spec, { mode: 'full', preserveNames })
    const parsed = parse(code)
    expect(parsed.syntaxErrors).toEqual([])
    expect(code).not.toMatch(BIDI_CONTROLS)
    expect(hasLoneSurrogate(code)).toBe(false)

    const { exports: generated, AppClient } = load(parsed.outputText)
    const find = (suffix: string) => Object.entries(generated).find(([name]) => name.endsWith(suffix))![1]
    const Client = find('Client')

    const appSpecStateKeys = (generated.APP_SPEC as { state: { keys: { global: Record<string, unknown> } } }).state.keys.global
    expect(Object.getPrototypeOf(appSpecStateKeys)).toBe(Object.prototype)
    expect(Object.keys(appSpecStateKeys)).toContain(protoName)
    expect(Object.getOwnPropertyDescriptor(appSpecStateKeys, protoName)?.value).toEqual(spec.state.keys.global[protoName])

    const storage = {
      getAll: async () => ({ [protoName]: 1n }),
      getValue: async (name: string) => name,
      getMap: async (name: string) => name,
      getMapValue: async (name: string) => name,
    }
    const client = new Client(
      Object.assign(new AppClient(), {
        params: {},
        state: { global: storage, local: () => storage, box: storage },
      }),
    )

    const expectedName = preserveNames ? protoName : defaultExpectedName
    const all = await client.state.global.getAll()
    expect(Object.getPrototypeOf(all)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(all, expectedName)?.value).toBe(1n)

    expect(Object.getPrototypeOf(client.state.global)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(client.state.global, expectedName)?.value).toBeInstanceOf(Function)

    expect(Object.getPrototypeOf(client.params)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(client.params, expectedName)?.value).toBeInstanceOf(Function)

    const structFieldNames = (generated.APP_SPEC.structs.S as Array<{ name: string }>).map((field) => field.name)
    expect(structFieldNames).toEqual([expectedName, 'value'])
  })
})

const canonicalSpec = {
  arcs: [],
  name: 'CanonicalTest',
  structs: {
    S: [
      { name: 'caf\u00e9', type: 'uint64' },
      { name: 'cafe\u0301', type: 'string' },
    ],
  },
  methods: [],
  state: {
    schema: { global: { ints: 2, bytes: 0 }, local: { ints: 0, bytes: 0 } },
    keys: {
      global: {
        'caf\u00e9': { keyType: 'AVMString', valueType: 'AVMUint64', key: 'YQ==' },
        'cafe\u0301': { keyType: 'AVMString', valueType: 'AVMUint64', key: 'Yg==' },
      },
      local: {},
      box: {},
    },
    maps: { global: {}, local: {}, box: {} },
  },
  bareActions: { create: [], call: [] },
} satisfies Arc56Contract

test.each([true, false])('canonical-equivalent duplicate names stay distinct with preserveNames %s', async (preserveNames) => {
  const code = generateClient(canonicalSpec, { mode: 'full', preserveNames })
  const parsed = parse(code)
  expect(parsed.syntaxErrors).toEqual([])

  const { exports: generated, AppClient } = load(parsed.outputText)
  const fieldNames = (generated.APP_SPEC.structs.S as Array<{ name: string }>).map((field) => field.name)
  expect(new Set(fieldNames).size).toBe(2)
  if (preserveNames) {
    expect(fieldNames).toEqual(['caf\u00e9', 'cafe\u0301'])
  } else {
    expect(fieldNames).toEqual(['caf\u00e9', 'caf\u00e91'])
  }

  const find = (suffix: string) => Object.entries(generated).find(([name]) => name.endsWith(suffix))![1]
  const Client = find('Client')
  const storage = {
    getAll: async () => ({ ['caf\u00e9']: 1n, ['cafe\u0301']: 2n }),
    getValue: async (name: string) => name,
    getMap: async (name: string) => name,
    getMapValue: async (name: string) => name,
  }
  const client = new Client(
    Object.assign(new AppClient(), {
      params: {},
      state: { global: storage, local: () => storage, box: storage },
    }),
  )
  const all = await client.state.global.getAll()
  expect(Object.getPrototypeOf(all)).toBe(Object.prototype)
  expect(Object.keys(all)).toHaveLength(2)
  expect(all['caf\u00e9']).toBe(1n)
  expect(all[preserveNames ? 'cafe\u0301' : 'caf\u00e91']).toBe(2n)
})

test.each([true, false])('TemplateVariables keys keep the exact names from the spec with preserveNames %s', (preserveNames) => {
  const names = ['UPDATABLE', 'some_value', 'someNumber', 'needs quotes', ...payloads]
  const spec = buildSpec('')
  spec.templateVariables = Object.fromEntries(names.map((name) => [name, { type: 'uint64' }]))

  const sourceFile = ts.createSourceFile('client.ts', generateClient(spec, { mode: 'full', preserveNames }), ts.ScriptTarget.Latest)
  const type = sourceFile.statements.filter(ts.isTypeAliasDeclaration).find((s) => s.name.text === 'TemplateVariables')!.type
  const keys = (type as ts.TypeLiteralNode).members.map((member) => (member.name as ts.Identifier | ts.StringLiteral).text)
  expect(keys).toEqual(names)
})
