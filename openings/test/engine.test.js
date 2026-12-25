import test from 'node:test'
import assert from 'node:assert/strict'
import { Ranking } from '../build/engine.mjs'

const read = rows => {
  const ranking = new Ranking()
  for (const [rank, score, uci] of rows) {
    ranking.read(`info depth 9 seldepth 9 multipv ${rank} score ${score} nodes 1 time 1 pv ${uci} a7a6`)
  }
  return ranking.latest
}
const full = [[1, 'cp 30', 'e2e4'], [2, 'cp 20', 'd2d4'], [3, 'mate -2', 'g2g4']]
const graded = { e2e4: 30, d2d4: 20, g2g4: -10000 }

test('a partial or inexact report never replaces or mixes with a full one', () => {
  assert.deepEqual(read(full), graded)
  assert.deepEqual(read([...full, [1, 'cp 25', 'd2d4'], [2, 'cp 24', 'e2e4']]), graded)
  assert.deepEqual(read([...full, [1, 'cp 25', 'd2d4'], [2, 'cp 24 upperbound', 'e2e4'], [3, 'mate -2', 'g2g4']]), graded)
})
