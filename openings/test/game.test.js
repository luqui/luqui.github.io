import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, RECOVERY_MOVES, givesAway } from '../game.js'
import { START, winPercent } from '../book.js'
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
    compare: async (key, ucis) => ucis.map(uci => ({ uci, cp: evals[uci] ?? bestAt(key) })).sort((a, b) => b.cp - a.cp),
    best: async key => bestAt(key),
    isStable: async (key, cp) => stable(key, cp),
    lines: async () => [{ uci: engine.shift() }],
    humanMove: async () => replies.shift(),
  }
}
const start = (script, color = 'w') => new Game({ analyst: scripted(script), color, advantage: 200 })

test('a mistake gives away the set amount since the high point', () => {
  const from = cp => winPercent(cp)
  assert.equal(givesAway(from(0), -200, 200), true)
  assert.equal(givesAway(from(0), -190, 200), false)
  assert.equal(givesAway(from(60), 0, 100), false, 'less than the set amount')
  assert.equal(givesAway(from(-90), -110, 100), false, 'crossing no line matters')
  assert.equal(givesAway(from(900), 700, 100), false, 'still winning')
  assert.equal(givesAway(from(900), 250, 200), false, 'still a big advantage')
  assert.equal(givesAway(from(300), 0, 200), true)
})

test('an advantage wins only once it is stable', async () => {
  const [messy, clear] = [at('e2e4', 'f7f6'), at('e2e4', 'f7f6', 'd2d4', 'a7a6')]
  const game = start({ replies: ['f7f6', 'a7a6'], best: { [messy]: 300, [clear]: 300 }, stable: key => key === clear })
  await game.play('e2e4')
  assert.equal(await game.reply(), 'good')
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

// White drifts from level to -2.2 over three moves, none of which loses it alone.
const slideScript = {
  evals: { a2a3: -80, b2b3: -150, c2c3: -220, d2d4: 0 },
  replies: ['a7a6', 'b7b6', 'e7e5'],
  best: { [at('a2a3', 'a7a6')]: -80, [at('a2a3', 'a7a6', 'b2b3', 'b7b6')]: -150 },
  refutation: 'd2d4',
}
async function slide() {
  const game = start({ ...slideScript, replies: [...slideScript.replies] })
  await game.play('a2a3'); await game.reply()
  await game.play('b2b3'); await game.reply()
  assert.equal(await game.play('c2c3'), 'slide')
  return game
}

test('a slow slide lets you step back through your moves since the high point', async () => {
  const game = await slide()
  assert.deepEqual(game.review.moves.map(m => m.san), ['a3', 'b3', 'c3'])
  assert.deepEqual([game.review.highCp, game.review.cp], [0, -220])
  assert.equal(game.key, at('a2a3', 'a7a6', 'b2b3', 'b7b6'))
  for (let i = 0; i < 5; i++) game.step(-1)
  assert.deepEqual([game.key, game.myTurn, game.side], [START, true, 'w'])
  game.step(1)
  assert.equal(game.key, at('a2a3', 'a7a6'))
})

test('improving any loose move continues the game from there, with a new high point', async () => {
  const game = await slide()
  game.step(-1)
  assert.equal(await game.play('b2b3'), 'same', 'the move already played is not a guess')
  assert.equal(await game.play('d2d4'), 'repaired')
  assert.deepEqual([game.key, game.review, game.myTurn], [at('a2a3', 'a7a6', 'd2d4'), null, false])
  assert.equal(await game.reply(), 'good')
})

test('failing to improve a slide loses, and names the loosest move', async () => {
  const failed = await slide()
  failed.analyst.compare = async (key, ucis) => ucis.map(uci => ({ uci, cp: -220 }))
  failed.analyst.lines = async () => [{ uci: 'd2d4', cp: 0 }]
  assert.equal(await failed.play('h2h3'), 'over')
  assert.deepEqual([failed.outcome.result, failed.outcome.culprit.san, failed.outcome.better], ['lost', 'a3', 'd4'])
})
