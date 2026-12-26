// Runs the rules against the engine that ships with the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Analyst, humanWeight, pickWeighted } from '../analyst.js'
import { Game } from '../game.js'
import { Book, boardAt, winPercent } from '../book.js'
import { spawnEngine } from '../build/engine.mjs'
import { seeded } from './fixture.js'

const enginePath = fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))
const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))

async function withEngine(run) {
  const engine = spawnEngine(process.execPath, [enginePath])
  try { await run(engine) } finally { engine.quit() }
}

test('weighted choice follows the distribution', () => {
  const items = [1, 2, 0, 7]
  const n = 1000
  const tally = items.map(() => 0)
  for (let i = 0; i < n; i++) tally[items.indexOf(pickWeighted(items, x => x, () => (i + 0.5) / n))]++
  assert.deepEqual(tally, [100, 200, 0, 700])
})

test('an advantage is stable only when nothing is happening', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine)
  const cases = {
    'a rook up in a quiet ending': ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - -', true],
    'a rook up, but facing mate in one': ['3r2k1/5ppp/8/8/8/8/RR3PPP/6K1 w - -', false],
    'a queen up, but it hangs': ['6k1/5ppp/8/3p4/4Q3/8/5PPP/6K1 w - -', false],
    'level': ['6k1/5ppp/8/8/8/8/5PPP/6K1 w - -', false],
    'in check': ['4r1k1/5ppp/8/8/8/8/3Q1PPP/4K3 w - -', false],
  }
  for (const [name, [key, stable]] of Object.entries(cases)) {
    assert.equal(await analyst.isStable(key, 200), stable, name)
  }
}))

test('whole games keep their promises, whatever the trainee plays', { timeout: 100000 }, async () => {
  const seeds = Array.from({ length: 24 }, (_, i) => i + 1)
  const seen = new Set()
  await Promise.all(Array.from({ length: 4 }, () => withEngine(async engine => {
    for (let seed; (seed = seeds.shift());) {
      const random = seeded(seed * 7919)
      const analyst = new Analyst(book, engine, { nodes: 3000 })
      const game = new Game({ analyst, color: 'wb'[seed % 2], advantage: 200, random })
      let mistakeAt = null
      let shown = null
      game.onMove = () => { shown = game.key }
      for (let ply = 0; !game.outcome; ply++) {
        const context = `seed ${seed}, ply ${ply}, ${game.key}`
        assert.ok(ply < 600, context)
        const before = game.key
        let result
        const { review } = game
        if (review) {
          // Mostly improve the loosest move, and sometimes guess.
          const worst = review.moves.reduce((a, b) => (b.loss > a.loss ? b : a))
          while (game.reviewed !== worst) game.step(-1)
          const lines = await analyst.lines(game.key)
          result = await game.play(lines[random() < 0.7 ? 0 : lines.length - 1].uci)
          if (result === 'repaired') assert.equal(game.history.length, worst.at + 1, context)
          if (result === 'same') result = await game.play(lines.find(m => m.uci !== worst.uci)?.uci ?? worst.uci)
          if (result === 'same') break
        } else if (game.myTurn) {
          const lines = await analyst.lines(game.key)
          const loss = m => winPercent(lines[0].cp) - winPercent(m.cp)
          result = await game.play(pickWeighted(lines, m => humanWeight(loss(m)), random).uci)
          if (result === 'mistake') mistakeAt = before
        } else {
          result = await game.reply()
          if (result === 'mistake') mistakeAt = game.history.at(-1).from
        }
        if (result === 'slide') assert.ok(game.review.moves.length > 1 && game.myTurn, context)
        seen.add(result)
        if (result === 'mistake') assert.ok(game.recovery && game.myTurn && shown === game.key, context)
        if (result === 'recovered') assert.deepEqual([game.key, game.side], [mistakeAt, game.color], context)
        assert.equal(result === 'over', !!game.outcome, context)
      }
      if (game.outcome.result === 'lost') assert.ok(game.recovery || game.review || boardAt(game.key).isGameOver(), `seed ${seed}: lost without an error`)
      if (game.outcome) seen.add(game.outcome.result)
    }
  })))
  for (const result of ['good', 'mistake', 'recovered', 'slide', 'repaired', 'won', 'lost']) assert.ok(seen.has(result), result)
})
