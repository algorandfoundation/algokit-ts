import ts from 'typescript'
import { Arc56Contract } from '@algorandfoundation/algokit-utils/types/app-arc56'
import { generate } from '../client/generate'
import { GeneratorOptions } from '../client/generator-context'
import { writeDocumentPartsToString } from '../output/writer'

export const optionCombinations: GeneratorOptions[] = [
  { mode: 'full', preserveNames: false },
  { mode: 'full', preserveNames: true },
  { mode: 'minimal', preserveNames: false },
  { mode: 'minimal', preserveNames: true },
]

export const generateClient = (spec: Arc56Contract, options: GeneratorOptions) => writeDocumentPartsToString(generate(spec, options))

export function transpileClient(code: string) {
  const { diagnostics, outputText } = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const syntaxErrors = (diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  return { syntaxErrors, outputText }
}
