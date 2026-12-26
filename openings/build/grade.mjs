// Grades every position of a tree: node grade.mjs TREE.jsonl EVALS.jsonl [NODES]
// EVALS.jsonl is appended to, so an interrupted run resumes where it stopped.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { winPercent } from '../book.js'
import { TOLERANCE } from './coverage.mjs'
import { spawnEngine } from './engine.mjs'

const LINES = 10

const readJsonl = path => readFileSync(path, 'utf8').trimEnd().split('\n').filter(Boolean).map(l => JSON.parse(l))

const [treePath, evalsPath, nodes = '1000000'] = process.argv.slice(2)
const tree = readJsonl(treePath)
const done = new Set(existsSync(evalsPath) ? readJsonl(evalsPath).map(e => e.key) : [])
const queue = tree.filter(p => !done.has(p.key))

// Covers every move within the loosest tolerance, and every move of the tree.
async function gradeAll(engine, { key, moves }) {
  let evals, lines = LINES
  for (;; lines *= 2) {
    evals = await engine.grade(key, { lines, nodes: nodes * lines / LINES })
    const cps = Object.values(evals)
    const covered = winPercent(Math.max(...cps)) - winPercent(Math.min(...cps)) > TOLERANCE
    if (covered || cps.length < lines) break
  }
  const only = Object.keys(moves).filter(uci => !(uci in evals))
  if (only.length) evals = { ...await engine.grade(key, { lines: only.length, nodes: nodes / 2, only }), ...evals }
  const missing = only.filter(uci => !(uci in evals))
  if (missing.length) throw new Error(`${key}: no grade for ${missing}`)
  return evals
}

let finished = 0
await Promise.all(Array.from({ length: availableParallelism() - 1 }, async () => {
  const engine = spawnEngine()
  for (let p; (p = queue.shift());) {
    appendFileSync(evalsPath, JSON.stringify({ key: p.key, evals: await gradeAll(engine, p) }) + '\n')
    if (++finished % 100 === 0) console.log(`${finished} graded, ${queue.length} left`)
  }
  engine.quit()
}))
