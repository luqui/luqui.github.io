import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, RECOVERY_MOVES, fault } from '../game.js'
import { START } from '../book.js'
import { at } from './fixture.js'

// An analyst with a script: evals by move played, a fixed best move, and
// chosen answers about stability. Unscripted moves and positions are level.
function scripted({ evals = {}, best = {}, stable = () => false, replies = [], engine = [], refutation }) {
  const bestAt = key => best[key] ?? 0
  const judge = async (key, uci) => {
    const cp = evals[uci] ?? bestAt(key)
    return { cp, best: Math.max(cp, bestAt(key)), bestUci: refutation }
  }
  return {
    judge, confirm: judge,
    best: async key => bestAt(key),
    isStable: async (key, cp) => stable(key, cp),
    lines: async () => [{ uci: engine.shift() }],
    humanMove: async () => replies.shift(),
  }
}
const start = (script, color = 'w') => new Game({ analyst: scripted(script), color, advantage: 200 })

test('a mistake hands over a significant advantage or throws away one', () => {
  assert.equal(fault({ cp: -200, best: 0 }, 200, false), 'even')
  assert.equal(fault({ cp: -190, best: 0 }, 200, false), null)
  assert.equal(fault({ cp: -900, best: -200 }, 200, false), null, 'already lost')
  assert.equal(fault({ cp: 90, best: 300 }, 200, true), 'advantage')
  assert.equal(fault({ cp: 110, best: 300 }, 200, true), null, 'still half of it')
  assert.equal(fault({ cp: 90, best: 300 }, 200, false), null, 'never had it')
})

test('an advantage wins only once it is stable', async () => {
  const [messy, clear] = [at('e2e4', 'f7f6'), at('e2e4', 'f7f6', 'd2d4', 'a7a6')]
  const game = start({ replies: ['f7f6', 'a7a6'], best: { [messy]: 300, [clear]: 300 }, stable: key => key === clear })
  await game.play('e2e4')
  assert.equal(await game.reply(), 'good')
  assert.equal(game.ahead, true)
  await game.play('d2d4')
  assert.equal(await game.reply(), 'over')
  assert.deepEqual([game.outcome.result, game.outcome.cp], ['won', 300])
})

test('refuting your own mistake, for more than one move, returns you to where you made it', async () => {
  const game = start({ evals: { g2g4: -250 }, engine: ['a2a3', 'b2b3'], stable: () => true })
  game.analyst.best = async () => 250
  assert.equal(await game.play('g2g4'), 'mistake')
  assert.deepEqual([game.side, game.myTurn], ['b', true])
  assert.equal(await game.play('d7d5'), 'good')
  assert.equal(await game.reply(), 'good', 'one move could be luck')
  assert.equal(await game.play('e7e5'), 'good')
  assert.equal(await game.reply(), 'recovered')
  assert.deepEqual([game.key, game.side, game.myTurn, game.recovery], [START, 'w', true, null])
})

test('failing to refute your own mistake loses, and shows the refutation', async () => {
  const game = start({ evals: { g2g4: -250, a7a6: 50 }, best: { [at('g2g4')]: 250 }, refutation: 'd7d5' })
  await game.play('g2g4')
  assert.equal(await game.play('a7a6'), 'over')
  assert.deepEqual([game.outcome.result, game.outcome.better], ['lost', 'd5'])
})

test('a refutation held long enough counts even if the position never settles', async () => {
  const shuffle = ['g8f6', 'b8c6', 'a7a6', 'b7b6', 'c8b7', 'e7e6']
  assert.equal(shuffle.length, RECOVERY_MOVES)
  const game = start({ evals: { g2g4: -250 }, engine: ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3'] })
  game.analyst.best = async () => 250
  await game.play('g2g4')
  const results = []
  for (const uci of shuffle) { await game.play(uci); results.push(await game.reply()) }
  assert.deepEqual(results, [...Array(RECOVERY_MOVES - 1).fill('good'), 'recovered'])
})

test('a reply that exposes the last move as a mistake is never shown, since it gives the refutation away', async () => {
  const exposed = at('e2e4', 'e7e5')
  const game = start({ replies: ['e7e5'], best: { [exposed]: -300 } })
  const shown = []
  game.onMove = () => shown.push(game.key)
  await game.play('e2e4')
  assert.equal(await game.reply(), 'mistake')
  assert.deepEqual([game.key, game.side, game.myTurn], [at('e2e4'), 'b', true])
  assert.deepEqual(shown, [at('e2e4')])
})
