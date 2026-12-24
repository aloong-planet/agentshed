// Shared expression boundary and readers for the workflow tests (CI, release, download count, action pins).
import { Evaluator, Lexer, Parser, data } from '@actions/expressions'
import { truthy } from '@actions/expressions/result'

function toData(value) {
  if (value === undefined || value === null) return new data.Null()
  if (typeof value === 'string') return new data.StringData(value)
  if (typeof value === 'boolean') return new data.BooleanData(value)
  if (typeof value === 'number') return new data.NumberData(value)
  const dictionary = new data.Dictionary()
  for (const [key, item] of Object.entries(value)) dictionary.add(key, toData(item))
  return dictionary
}

const TEMPLATE = /^\$\{\{([\s\S]*)\}\}$/

/** One expression, as GitHub's evaluator reads it; a status function (success(), always()…) is not known here */
export function evaluate(expression, context) {
  const { tokens } = new Lexer(expression.trim().replace(TEMPLATE, '$1')).lex()
  return new Evaluator(new Parser(tokens, Object.keys(context), []).parse(), toData(context)).evaluate()
}

/** Whether a job's or a step's `if` holds; no `if` always holds */
export const holds = (condition, context) => condition === undefined || truthy(evaluate(condition, context))

/** A workflow string as the runner reads it: each `${{ }}` in it evaluated and turned into a string, the rest literal */
export const text = (value, context) =>
  String(value).replace(/\$\{\{((?:'[^']*'|[^'])*?)\}\}/g, (_, expression) => evaluate(expression, context).coerceString())

/** The env of a job or of a step as the runner sets it */
export function jobEnv(job, context) {
  return Object.fromEntries(Object.entries(job.env ?? {}).map(([key, value]) => [key, text(value, context)]))
}

/** Every string in the parsed workflow, with the path that leads to it */
export function* strings(value, path = []) {
  if (typeof value === 'string') yield { path: path.join('.'), value }
  else if (value !== null && typeof value === 'object') for (const [key, item] of Object.entries(value)) yield* strings(item, [...path, key])
}
