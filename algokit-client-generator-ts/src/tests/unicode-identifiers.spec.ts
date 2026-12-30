import { describe, expect, test } from 'vitest'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { getSanitizer, isSafeIdentifier, toSafeIdentifier } from '../util/sanitization'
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
  ])('toSafeIdentifier(%j) is %j', (value, expected) => {
    const result = toSafeIdentifier(value)
    expect(result).toBe(expected)
    expect(isSafeIdentifier(result)).toBe(true)
  })

  test.each(['', '!!!', ' ', '\u{1f600}'])('toSafeIdentifier rejects %j', (value) => {
    expect(() => toSafeIdentifier(value)).toThrow('has no characters that can be used in an identifier')
  })

  test('camel/pascal casing supports Unicode case and combining marks', () => {
    const sanitiser = getSanitizer({ mode: 'full', preserveNames: false })
    expect(sanitiser.makeSafeTypeIdentifier('café_struct')).toBe('CaféStruct')
    expect(sanitiser.makeSafePropertyIdentifier('café_arg')).toBe('caféArg')
    expect(sanitiser.makeSafePropertyIdentifier('किताब')).toBe('किताब')
    expect(sanitiser.makeSafePropertyIdentifier('ПриветМир')).toBe('приветМир')
  })

  test('names without usable characters are rejected', () => {
    const spec = structuredClone(unicodeSpec)
    spec.structs = { S: [{ name: '!', type: 'uint64' }] }
    spec.methods = []
    const error = 'has no characters that can be used in an identifier'
    expect(() => generateClient(spec, { preserveNames: false, mode: 'full' })).toThrow(error)
    expect(() => generateClient(spec, { preserveNames: true, mode: 'full' })).toThrow(error)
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
      expect(code).toContain("'cafe\u0301':")
    } else {
      expect(code).toContain('café1:')
    }
  })
})
