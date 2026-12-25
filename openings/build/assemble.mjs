// Combines a tree, its evals, and opening names into the app's book:
// node assemble.mjs TREE.jsonl EVALS.jsonl ECO_DIR SOURCE > book.json
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Chess } from '../vendor/chess.js/chess.js'
import { START, applyUci, keyOf, winPercent } from '../book.js'
import { TOLERANCE } from '../game.js'

const readJsonl = path => readFileSync(path, 'utf8').trimEnd().split('\n').map(l => JSON.parse(l))

const [treePath, evalsPath, ecoDir, source] = process.argv.slice(2)
const tree = readJsonl(treePath)
const inTree = new Set(tree.map(p => p.key))
const evalsOf = new Map(readJsonl(evalsPath).map(e => [e.key, e.evals]))

const names = new Map()
for (const file of readdirSync(ecoDir).filter(f => f.endsWith('.tsv'))) {
  for (const row of readFileSync(join(ecoDir, file), 'utf8').trim().split('\n').slice(1)) {
    const [, name, pgn] = row.split('\t')
    const chess = new Chess()
    chess.loadPgn(pgn)
    names.set(keyOf(chess), name)
  }
}

const positions = {}
for (const { key, moves } of tree) {
  const evals = evalsOf.get(key)
  const best = Math.max(...Object.values(evals))
  const graded = {}
  for (const [uci, cp] of Object.entries(evals).sort((a, b) => b[1] - a[1])) {
    const games = inTree.has(applyUci(key, uci).key) ? moves[uci] ?? 1 : 0
    const tolerable = winPercent(best) - winPercent(cp) <= TOLERANCE.relaxed
    if (games || tolerable || moves[uci]) graded[uci] = [cp, games]
  }
  positions[key] = { ...(names.has(key) && { name: names.get(key) }), moves: graded }
}
if (!positions[START]) throw new Error('the tree must contain the start position')
process.stdout.write(JSON.stringify({ source, positions }))
