// Checks the shipped book.json, so a bad rebuild cannot be committed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Book, START, applyUci } from '../book.js'
import { Game, TOLERANCE, goodOptions } from '../game.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const keys = Object.keys(book.positions)

test('every move is legal, and leads into the book exactly when it has games', () => {
  const reached = new Set([START])
  for (const key of keys) {
    for (const { uci, games } of book.moves(key)) {
      const child = applyUci(key, uci).key
      if (games) reached.add(child)
      assert.equal(games > 0, book.has(child), `${key} ${uci}`)
    }
  }
  assert.deepEqual(keys.filter(key => !reached.has(key)), [], 'every position is reachable')
})

test('every position has an acceptable move at every tolerance', () => {
  for (const key of keys) {
    assert.ok(book.moves(key).some(m => book.grade(key, m.uci).loss === 0), key)
  }
})

test('known openings get the expected verdicts', () => {
  const at = line => line.reduce((key, uci) => applyUci(key, uci).key, START)
  const verdict = (line, uci) => book.grade(at(line), uci).loss <= TOLERANCE.normal
  for (const uci of ['e2e4', 'd2d4', 'c2c4', 'g1f3']) assert.ok(verdict([], uci), uci)
  for (const uci of ['g2g4', 'f2f3']) assert.ok(!verdict([], uci), uci)
  for (const uci of ['e7e5', 'c7c5', 'e7e6', 'c7c6']) assert.ok(verdict(['e2e4'], uci), uci)
  assert.ok(!verdict(['e2e4', 'e7e5'], 'd1h5'), 'early queen')
  assert.ok(!verdict(['e2e4', 'e7e5', 'g1f3'], 'f7f6'), 'Damiano')
  assert.ok(goodOptions(book, START, TOLERANCE.normal).length >= 5)
})

test('random play by either colour always finishes with a win', () => {
  let state = 1
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < 400; i++) {
    const seed = state
    const game = new Game(book, { color: 'wb'[i % 2], tolerance: TOLERANCE.normal, random })
    while (!game.outcome) {
      if (!game.myTurn) { game.reply(); continue }
      const moves = book.moves(game.key)
      game.play(moves[Math.floor(random() * moves.length)].uci)
      assert.ok(game.history.length < 100, `seed ${seed}`)
    }
  }
})
