import test from 'node:test'
import assert from 'node:assert/strict'
import { Progress } from '../progress.js'

const memoryStorage = () => {
  const items = new Map()
  return { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) }
}

test('counts persist, and slots hide which option is which', () => {
  const storage = memoryStorage()
  const progress = new Progress(storage)
  assert.equal(progress.record('p', 'c'), true)
  assert.equal(progress.record('p', 'c'), false)
  progress.record('p', 'b')
  progress.record('q', 'a')
  const options = ['a', 'b', 'c'].map(uci => ({ uci }))
  assert.deepEqual(new Progress(storage).slots('p', options), [2, 1, 0])
})
