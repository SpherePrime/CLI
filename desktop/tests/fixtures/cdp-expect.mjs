import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { until } from './cdp-wait.mjs'

function matches(actual, expected) {
  return expected instanceof RegExp ? typeof actual === 'string' && expected.test(actual) : actual === expected
}

export function expect(subject) {
  const check = (field, expected, options, attribute, test = matches) => until(
    `${subject.description} ${attribute || field} ${expected}`,
    () => subject.read(field, attribute),
    result => test(attribute ? result?.value : result, expected), options
  )
  return {
    toBe: expected => assert.equal(subject, expected),
    toContainEqual: expected => assert(subject.some(item => isDeepStrictEqual(item, expected)), `Missing ${JSON.stringify(expected)}`),
    toBeLessThanOrEqual: expected => assert(subject <= expected, `${subject} > ${expected}`),
    toBeVisible: options => check('visible', true, options),
    toHaveCount: (expected, options) => check('count', expected, options),
    toHaveValue: (expected, options) => check('value', expected, options),
    toHaveText: (expected, options) => check('text', expected, options),
    toContainText: (expected, options) => check('text', expected, options, undefined,
      (value, part) => typeof part === 'string' ? value?.includes(part) : matches(value, part)),
    toHaveClass: (expected, options) => check('attribute', expected, options, 'class'),
    toHaveAttribute: (name, expected, options) => check('attribute', expected, options, name)
  }
}

expect.poll = read => ({
  toBe: expected => until(`expected ${expected}`, read, value => value === expected),
  toContain: expected => until(`expected to contain ${expected}`, read, value => value.includes(expected)),
  toBeGreaterThan: expected => until(`expected > ${expected}`, read, value => value > expected)
})
