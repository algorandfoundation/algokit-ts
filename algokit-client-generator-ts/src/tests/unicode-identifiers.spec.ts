import path from 'path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { getStateNames } from '../client/helpers/state-names'
import { validateApplicationJson } from '../schema/load'
import {
  isSafeVariableIdentifier,
  isValidIdentifier,
  toCamelCaseIdentifier,
  toPreservedVariableIdentifier,
} from '../util/identifier-naming'
import { getSanitizer, getUniqueTypeNames, renderMethodIdentifier, renderPropertyIdentifier } from '../util/sanitization'
import { generateClient, optionCombinations, transpileClient } from './generation-helpers'

const unicodeSpec = {
  arcs: [],
  name: 'caféApp',
  structs: {
    caféStruct: [
      { name: 'caf\u00e9', type: 'uint64' },
      { name: 'cafe\u0301', type: 'string' },
      { name: '变量', type: 'uint64' },
    ],
  },
  methods: [
    {
      name: 'getCafé',
      args: [{ name: 'caf\u00e9Arg', type: '(uint64,string,uint64)', struct: 'caféStruct' }],
      returns: { type: '(uint64,string,uint64)', struct: 'caféStruct' },
      actions: { create: [], call: ['NoOp'] },
    },
  ],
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
  bareActions: { create: ['NoOp'], call: [] },
} as unknown as Arc56Contract

const canonicalEquivalentNamesSpec = {
  arcs: [],
  name: 'CanonicalNames',
  structs: {
    'caf\u00e9': [{ name: 'value', type: 'uint64' }],
    'cafe\u0301': [{ name: 'value', type: 'string' }],
  },
  methods: [
    {
      name: 'getCaf\u00e9',
      args: [
        { name: 'a\u0301rg', type: 'uint64' },
        { name: '\u00e1rg', type: 'string' },
      ],
      returns: { type: 'void' },
      actions: { create: [], call: ['NoOp'] },
    },
    {
      name: 'getCafe\u0301',
      args: [],
      returns: { type: 'void' },
      actions: { create: [], call: ['NoOp'] },
    },
  ],
  state: {
    schema: { global: { ints: 0, bytes: 0 }, local: { ints: 0, bytes: 0 } },
    keys: { global: {}, local: {}, box: {} },
    maps: { global: {}, local: {}, box: {} },
  },
  bareActions: { create: [], call: [] },
} as unknown as Arc56Contract

const grammarSpecialMethodNames = ['constructor', 'prototype', 'new']

function makeGrammarSpecialMethodsSpec(readonly: boolean) {
  return {
    arcs: [],
    name: 'SpecialMethods',
    structs: {
      S: [{ name: 'value', type: 'uint64' }],
    },
    methods: grammarSpecialMethodNames.map((name) => ({
      name,
      args: [{ name: 'value', type: 'uint64' }],
      returns: { type: 'void' },
      readonly,
      actions: { create: ['NoOp'], call: ['NoOp'] },
    })),
    state: {
      schema: { global: { ints: 0, bytes: 0 }, local: { ints: 0, bytes: 0 } },
      keys: { global: {}, local: {}, box: {} },
      maps: { global: {}, local: {}, box: {} },
    },
    bareActions: { create: ['NoOp'], call: [] },
  } as unknown as Arc56Contract
}

function makeObjectPrototypeMemberSpec() {
  return {
    arcs: [],
    name: 'PrototypeMembers',
    structs: {
      constructor: [{ name: 'value', type: 'uint64' }],
      toString: [{ name: 'value', type: 'string' }],
    },
    methods: [
      {
        name: 'ping',
        args: [
          { name: 'constructor', type: 'uint64' },
          { name: 'toString', type: 'string' },
        ],
        returns: { type: 'void' },
        actions: { create: [], call: ['NoOp'] },
      },
    ],
    state: {
      schema: { global: { ints: 2, bytes: 0 }, local: { ints: 0, bytes: 0 } },
      keys: {
        global: {
          constructor: { keyType: 'AVMString', valueType: 'AVMUint64', key: 'YQ==' },
          toString: { keyType: 'AVMString', valueType: 'AVMUint64', key: 'Yg==' },
        },
        local: {},
        box: {},
      },
      maps: { global: {}, local: {}, box: {} },
    },
    bareActions: { create: ['NoOp'], call: [] },
  } as unknown as Arc56Contract
}

function makeClassParamsFactorySpec() {
  const spec = makeGrammarSpecialMethodsSpec(false)
  spec.methods = [
    {
      name: 'constructor',
      args: [{ name: 'value', type: 'uint64' }],
      returns: { type: 'void' },
      actions: { create: ['NoOp'], call: ['NoOp'] },
    },
    {
      name: 'new',
      args: [],
      returns: { type: 'void' },
      readonly: true,
      actions: { create: [], call: ['NoOp'] },
    },
  ]
  return spec
}

function getMethodDeclarationName(node: ts.PropertyName): { name: string; computed: boolean } | undefined {
  if (ts.isIdentifier(node)) return { name: node.text, computed: false }
  if (ts.isStringLiteral(node)) return { name: node.text, computed: false }
  if (ts.isComputedPropertyName(node) && ts.isStringLiteral(node.expression)) {
    return { name: node.expression.text, computed: true }
  }
  return undefined
}

function getGrammarSpecialDeclarationInfo(code: string) {
  const sourceFile = ts.createSourceFile('client.ts', code, ts.ScriptTarget.Latest, true)
  const names = new Set<string>()
  const nonComputed: string[] = []
  let constructSignatures = 0
  let paramsFactoryConstructors = 0
  const visit = (node: ts.Node) => {
    if (ts.isConstructSignatureDeclaration(node)) constructSignatures++
    if (ts.isConstructorDeclaration(node)) {
      const parent = node.parent
      if (ts.isClassDeclaration(parent) && parent.name?.text.endsWith('ParamsFactory')) paramsFactoryConstructors++
    }
    if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isPropertyAssignment(node)) {
      const name = getMethodDeclarationName(node.name)
      if (name && grammarSpecialMethodNames.includes(name.name)) {
        names.add(name.name)
        if (!name.computed) nonComputed.push(`${name.name} at ${node.getText(sourceFile)}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return { names, nonComputed, constructSignatures, paramsFactoryConstructors }
}

function typeCheckGeneratedClients(clients: Record<string, string>) {
  const compilerOptions: ts.CompilerOptions = {
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    esModuleInterop: true,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: ['node'],
  }
  const entries = Object.entries(clients).map(([label, source]) => ({
    fileName: path.join(__dirname, `__generated_${label}.ts`),
    source,
  }))
  const fileNames = entries.map((entry) => entry.fileName)
  const sources = new Map(entries.map((entry) => [entry.fileName, entry.source]))
  const host = ts.createCompilerHost(compilerOptions)
  const defaultFileExists = host.fileExists.bind(host)
  const defaultReadFile = host.readFile.bind(host)
  const defaultGetSourceFile = host.getSourceFile.bind(host)
  host.fileExists = (fileName) => sources.has(fileName) || defaultFileExists(fileName)
  host.readFile = (fileName) => sources.get(fileName) ?? defaultReadFile(fileName)
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const source = sources.get(fileName)
    if (source !== undefined) return ts.createSourceFile(fileName, source, languageVersion, true)
    return defaultGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile)
  }
  const program = ts.createProgram(fileNames, compilerOptions, host)
  return ts
    .getPreEmitDiagnostics(program)
    .filter((diagnostic) => diagnostic.file && sources.has(diagnostic.file.fileName))
    .map(
      (diagnostic) =>
        `${path.basename(diagnostic.file!.fileName)}:${diagnostic.file!.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1}: TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`,
    )
}

function getDuplicateDeclarationNames(code: string) {
  const sourceFile = ts.createSourceFile('client.ts', code, ts.ScriptTarget.Latest)
  const duplicates: string[] = []
  const check = (context: string, names: Array<string | undefined>) => {
    const seen = new Set<string>()
    for (const name of names) {
      if (!name) continue
      if (seen.has(name)) duplicates.push(`${context}: ${name}`)
      seen.add(name)
    }
  }
  check(
    'top-level',
    sourceFile.statements
      .filter(
        (statement) => ts.isTypeAliasDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement),
      )
      .map((statement) => statement.name?.text),
  )
  const visit = (node: ts.Node) => {
    if (ts.isClassDeclaration(node)) {
      check(
        `class ${node.name?.text}`,
        node.members.map((member) => ('name' in member && member.name ? member.name.getText(sourceFile) : undefined)),
      )
    }
    if (ts.isTypeLiteralNode(node)) {
      check(
        'type literal',
        node.members.filter((member) => ts.isPropertySignature(member)).map((member) => member.name.getText(sourceFile)),
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return duplicates
}

describe('Unicode identifiers', () => {
  test.each([
    ['valid_name', 'valid_name'],
    ['camelCase', 'camelCase'],
    ['class', 'class_'],
    ['1abc', '_1abc'],
    ['a b-c', 'a_b_c'],
    ['caf\u00e9', 'caf\u00e9'],
    ['cafe\u0301', 'caf\u00e9'],
    ['\u212a', 'K'],
    ['\ufb01', 'fi'],
    ['\uff43\uff4c\uff41\uff53\uff53', 'class_'],
    ['\u0301abc', '_\u0301abc'],
    ['\u00b2', '_2'],
    ['变量', '变量'],
    ['___', '___'],
  ])('toPreservedVariableIdentifier(%j) is %j', (value, expected) => {
    const result = toPreservedVariableIdentifier(value)
    expect(result).toBe(expected)
    expect(isSafeVariableIdentifier(result)).toBe(true)
  })

  test.each(['', '!!!', ' ', '\u{1f600}'])('toPreservedVariableIdentifier gives %j a safe fallback', (value) => {
    expect(toPreservedVariableIdentifier(value)).toBe('_')
  })

  test('camel/pascal casing supports Unicode case and combining marks', () => {
    const sanitizer = getSanitizer({ mode: 'full', preserveNames: false })
    expect(sanitizer.makeSafeTypeIdentifier('café_struct')).toBe('CaféStruct')
    expect(sanitizer.makeSafePropertyIdentifier('café_arg')).toBe('caféArg')
    expect(sanitizer.makeSafePropertyIdentifier('किताब')).toBe('किताब')
    expect(sanitizer.makeSafePropertyIdentifier('ПриветМир')).toBe('приветМир')
    for (const value of ['café_struct', 'café_arg', 'किताब', 'ПриветМир']) {
      expect(isValidIdentifier(sanitizer.makeSafePropertyIdentifier(value))).toBe(true)
      expect(isValidIdentifier(sanitizer.makeSafeTypeIdentifier(value))).toBe(true)
    }
  })

  test('casing re-normalizes combining marks exposed by separator removal', () => {
    const camel = toCamelCaseIdentifier('a_\u0300')
    expect(camel).toBe('\u00e0')
    expect(isValidIdentifier(camel)).toBe(true)
    expect(renderPropertyIdentifier(camel)).toBe('\u00e0')

    const sanitizer = getSanitizer({ mode: 'full', preserveNames: false })
    const pascal = sanitizer.makeSafeTypeIdentifier('a_\u0300')
    expect(pascal).toBe('\u00c0')
    expect(isValidIdentifier(pascal)).toBe(true)
  })

  test('casing normalizes decomposed case mappings and disambiguates NFKC-equivalent names', () => {
    const sanitizer = getSanitizer({ mode: 'full', preserveNames: false })
    const typeName = sanitizer.makeSafeTypeIdentifier('\u0390')
    expect(typeName).toBe('\u03aa\u0301')
    expect(typeName.normalize('NFKC')).toBe(typeName)
    expect(isValidIdentifier(typeName)).toBe(true)
    expect(sanitizer.makeSafeTypeIdentifier('\u03aa\u0301')).toBe(typeName)

    const unique = getUniqueTypeNames(['\u0390', '\u03aa\u0301'], sanitizer)
    expect(new Set(unique).size).toBe(2)
    expect(unique).toEqual([`${typeName}1`, typeName])
    for (const name of unique) expect(isValidIdentifier(name)).toBe(true)
  })

  test('camel/pascal casing keeps the previous behavior for ASCII names with digits', () => {
    const sanitizer = getSanitizer({ mode: 'full', preserveNames: false })
    expect(sanitizer.makeSafePropertyIdentifier('Foo2')).toBe('foo2')
    expect(sanitizer.makeSafeTypeIdentifier('Foo2')).toBe('Foo2')
    expect(sanitizer.makeSafePropertyIdentifier('Uint64')).toBe('uint64')
    expect(sanitizer.makeSafeTypeIdentifier('Uint64')).toBe('Uint64')
    expect(sanitizer.makeSafePropertyIdentifier('foo_2')).toBe('foo_2')
    expect(sanitizer.makeSafeTypeIdentifier('foo_2')).toBe('Foo_2')
    expect(sanitizer.makeSafePropertyIdentifier('A1B2')).toBe('a1B2')
    expect(sanitizer.makeSafeTypeIdentifier('A1B2')).toBe('A1B2')
  })

  test('preserveNames keeps exact names, rendered separately from their accessors', () => {
    const sanitizer = getSanitizer({ mode: 'full', preserveNames: true })
    const propertyName = sanitizer.makeSafePropertyIdentifier('foo bar')
    expect(propertyName).toBe('foo bar')
    expect(renderPropertyIdentifier(propertyName)).toBe('"foo bar"')
    expect(sanitizer.getSafeMemberAccessor(propertyName)).toBe("['foo bar']")
    expect(renderPropertyIdentifier('__proto__')).toBe("['__proto__']")
    expect(sanitizer.getSafeMemberAccessor('__proto__')).toBe("['__proto__']")
    expect(sanitizer.getSafeMemberAccessor('constructor')).toBe("['constructor']")
    expect(sanitizer.getSafeMemberAccessor('toString')).toBe("['toString']")
    expect(sanitizer.getSafeMemberAccessor('normalName')).toBe('.normalName')
    expect(renderMethodIdentifier('constructor')).toBe("['constructor']")
    expect(renderMethodIdentifier('prototype')).toBe("['prototype']")
    expect(renderMethodIdentifier('new')).toBe("['new']")
    expect(renderMethodIdentifier('__proto__')).toBe("['__proto__']")
    expect(renderMethodIdentifier('normalName')).toBe('normalName')
    expect(renderMethodIdentifier('foo bar')).toBe('"foo bar"')
  })

  test('state key and map names remain unique when the map suffix collides', () => {
    const sanitizer = getSanitizer({ mode: 'full', preserveNames: false })
    const names = getStateNames(sanitizer, { foo: {}, fooMap: {} }, { foo: {} })
    expect(Object.values(names.keys)).toEqual(['foo', 'fooMap'])
    expect(Object.values(names.maps)).toEqual(['fooMap1'])
  })

  test.each(['full', 'minimal'] as const)(
    'preserves punctuation-only method, argument and struct field names in %s mode',
    (mode) => {
      const spec = structuredClone(unicodeSpec)
      spec.structs = {
        S: [
          { name: '!!!', type: 'uint64' },
          { name: '???', type: 'string' },
        ],
      }
      spec.methods = [
        {
          name: '!!!',
          args: [
            { name: '!!!', type: '(uint64,string)', struct: 'S' },
            { name: '???', type: 'uint64' },
          ],
          returns: { type: 'void' },
          actions: { create: [], call: ['NoOp'] },
        },
      ]
      const code = generateClient(spec, { preserveNames: true, mode })
      expect(code).toContain('"!!!"')
      expect(code).toContain('"???"')
      expect(transpileClient(code).syntaxErrors).toEqual([])
      expect(typeCheckGeneratedClients({ punctuation: code })).toEqual([])
    },
    30_000,
  )

  test.each(['full', 'minimal'] as const)(
    'preserves punctuation-only struct names without type collisions in %s mode',
    (mode) => {
      const input = structuredClone(unicodeSpec)
      input.structs = {
        '!!!': [{ name: 'value', type: 'uint64' }],
        '???': [{ name: 'value', type: 'string' }],
        _: [{ name: 'value', type: 'bool' }],
      }
      input.methods = [
        {
          name: 'get',
          args: [
            { name: 'first', type: '(uint64)', struct: '!!!' },
            { name: 'second', type: '(string)', struct: '???' },
          ],
          returns: { type: '(bool)', struct: '_' },
          actions: { create: [], call: ['NoOp'] },
        },
      ]
      const spec = validateApplicationJson(input, 'punctuation.arc56.json')
      const code = generateClient(spec, { preserveNames: true, mode })
      expect(code).toContain('export type _ =')
      expect(code).toContain('export type _1 =')
      expect(code).toContain('export type _2 =')
      expect(code).toContain('first: _1')
      expect(code).toContain('second: _2')
      expect(code).toContain("APP_SPEC.structs['!!!']")
      expect(code).toContain("APP_SPEC.structs['???']")
      expect(getDuplicateDeclarationNames(code)).toEqual([])
      expect(typeCheckGeneratedClients({ struct_names: code })).toEqual([])
    },
    30_000,
  )

  test('default mode rejects struct field names without usable characters', () => {
    const spec = structuredClone(unicodeSpec)
    spec.structs = { S: [{ name: '!', type: 'uint64' }] }
    spec.methods = []
    const error = 'has no characters that can be used in an identifier'
    expect(() => generateClient(spec, { preserveNames: false, mode: 'full' })).toThrow(error)
  })

  test.each([false, true])('overloaded punctuation-only method names with preserveNames %s', (preserveNames) => {
    const spec = {
      arcs: [],
      name: 'OverloadedInvalidMethod',
      structs: {},
      methods: [
        { name: '!!!', args: [{ name: 'a', type: 'uint64' }], returns: { type: 'void' }, actions: { create: [], call: ['NoOp'] } },
        { name: '!!!', args: [{ name: 'b', type: 'string' }], returns: { type: 'void' }, actions: { create: [], call: ['NoOp'] } },
      ],
      state: {
        schema: { global: { ints: 0, bytes: 0 }, local: { ints: 0, bytes: 0 } },
        keys: { global: {}, local: {}, box: {} },
        maps: { global: {}, local: {}, box: {} },
      },
      bareActions: { create: [], call: [] },
    } as unknown as Arc56Contract
    if (!preserveNames) {
      expect(() => generateClient(spec, { preserveNames, mode: 'full' })).toThrow('has no characters that can be used in an identifier')
    } else {
      const code = generateClient(spec, { preserveNames, mode: 'full' })
      expect(code).toContain('"!!!(uint64)void"')
      expect(code).toContain('"!!!(string)void"')
      expect(typeCheckGeneratedClients({ overloaded: code })).toEqual([])
    }
  })

  test('contract names without usable characters leave the generated names unprefixed', () => {
    const spec = structuredClone(unicodeSpec)
    spec.name = '!!!'
    const code = generateClient(spec, { preserveNames: false, mode: 'full' })
    expect(code).toContain('export class Client')
    expect(code).toContain('export class Factory')
  })

  test.each(optionCombinations)('generates a valid client for Unicode names with $mode/$preserveNames', (options) => {
    const code = generateClient(unicodeSpec, options)
    expect(transpileClient(code).syntaxErrors).toEqual([])

    const expectedName = options.preserveNames ? 'caféApp' : 'CaféApp'
    const expectedStruct = options.preserveNames ? 'caféStruct' : 'CaféStruct'
    expect(code).toContain(`export class ${expectedName}Client`)
    expect(code).toContain(`export type ${expectedStruct} =`)
    expect(code).toContain('café:')
    expect(code).toContain('变量:')
    expect(code).toContain('caféArg:')
    if (options.preserveNames) {
      expect(code).toContain('"cafe\u0301":')
    } else {
      expect(code).toContain('café1:')
    }
  })

  test.each(optionCombinations)(
    'canonical-equivalent struct, method and argument names stay distinct with $mode/$preserveNames',
    (options) => {
      const code = generateClient(canonicalEquivalentNamesSpec, options)
      expect(transpileClient(code).syntaxErrors).toEqual([])
      expect(getDuplicateDeclarationNames(code)).toEqual([])
    },
  )

  test.each([false, true])(
    'grammar-special method and Object.prototype names generate type-checkable clients with preserveNames %s',
    (preserveNames) => {
      const clients: Record<string, string> = {}

      for (const readonly of [false, true]) {
        const label = `${readonly ? 'readonly' : 'normal'}_${preserveNames ? 'pn' : 'default'}`
        const code = generateClient(makeGrammarSpecialMethodsSpec(readonly), { mode: 'full', preserveNames })
        expect(transpileClient(code).syntaxErrors).toEqual([])
        const info = getGrammarSpecialDeclarationInfo(code)
        expect(info.names).toEqual(new Set(grammarSpecialMethodNames))
        expect(info.nonComputed).toEqual([])
        expect(info.constructSignatures).toBe(0)
        expect(info.paramsFactoryConstructors).toBe(0)
        expect(code).toContain('export const SpecialMethodsParamsFactory = {')
        clients[label] = code
      }

      const classCode = generateClient(makeClassParamsFactorySpec(), { mode: 'full', preserveNames })
      expect(transpileClient(classCode).syntaxErrors).toEqual([])
      expect(classCode).toContain('export abstract class SpecialMethodsParamsFactory {')
      expect(classCode).toContain("static ['constructor'](params:")
      expect(classCode).toContain("static ['new'](params:")
      const classInfo = getGrammarSpecialDeclarationInfo(classCode)
      expect(classInfo.nonComputed).toEqual([])
      expect(classInfo.constructSignatures).toBe(0)
      expect(classInfo.paramsFactoryConstructors).toBe(0)
      clients[`class_${preserveNames ? 'pn' : 'default'}`] = classCode

      const protoCode = generateClient(makeObjectPrototypeMemberSpec(), { mode: 'full', preserveNames })
      expect(transpileClient(protoCode).syntaxErrors).toEqual([])
      expect(protoCode).toContain("APP_SPEC.structs['constructor']")
      expect(protoCode).toContain("APP_SPEC.structs['toString']")
      expect(protoCode).toContain("result['constructor']")
      expect(protoCode).toContain("result['toString']")
      expect(protoCode).toContain("params.args['constructor']")
      expect(protoCode).toContain("params.args['toString']")
      clients[`proto_${preserveNames ? 'pn' : 'default'}`] = protoCode

      expect(typeCheckGeneratedClients(clients)).toEqual([])
    },
    30_000,
  )
})
