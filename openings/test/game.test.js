import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, TOLERANCE, goodOptions, pickWeighted } from '../game.js'
import { START } from '../book.js'
import { makeBook } from './fixture.js'

const book = makeBook({
  e2e4: { cp: 30, games: 10, next: {
    e7e5: { cp: -30, games: 9, next: {
      g1f3: { cp: 30, games: 5 },
      b1c3: { cp: 10, games: 5 },
    } },
    f7f6: { cp: -120, games: 1, next: {
      d2d4: { cp: 130, games: 1, next: { e7e6: { cp: -130, games: 1 } } },
      a2a3: { cp: 20, games: 1 },
    } },
  } },
  a2a3: { cp: 0, games: 0 },
  g2g4: { cp: -120, games: 1, next: { d7d5: { cp: 120, games: 1 } } },
})
const newGame = (random = () => 0) =>
  new Game(book, { color: 'w', tolerance: TOLERANCE.normal, random })
const lastReply = () => 0.999

test('a bad move is rejected and changes nothing, whether graded or unlisted', () => {
  const game = newGame()
  for (const uci of ['g2g4', 'f2f3']) {
    assert.equal(game.play(uci).accepted, false)
    assert.deepEqual([game.key, game.history, game.outcome], [START, [], null])
  }
})

test('good options are the acceptable moves inside the book', () => {
  assert.deepEqual(goodOptions(book, START, TOLERANCE.normal).map(m => m.uci), ['e2e4'])
  assert.deepEqual(goodOptions(book, START, 100).map(m => m.uci), ['e2e4', 'g2g4'])
})

test('a sound move that leaves the book wins by theory', () => {
  const game = newGame()
  assert.equal(game.play('a2a3').accepted, true)
  assert.deepEqual(game.outcome, { reason: 'theory', cp: 0 })
})

test('punishing an opponent mistake wins by advantage, while missing the punishment is rejected', () => {
  const game = newGame(lastReply)
  game.play('e2e4')
  assert.equal(game.reply(), 'f7f6')
  assert.equal(game.play('a2a3').accepted, false)
  assert.equal(game.outcome, null)
  game.play('d2d4')
  assert.deepEqual(game.outcome, { reason: 'advantage', cp: 130 })
})

test('weighted choice follows the distribution', () => {
  const items = [1, 2, 0, 7]
  const n = 1000
  const tally = items.map(() => 0)
  for (let i = 0; i < n; i++) tally[items.indexOf(pickWeighted(items, x => x, () => (i + 0.5) / n))]++
  assert.deepEqual(tally, [100, 200, 0, 700])
})
