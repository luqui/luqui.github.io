import { START, applyUci, turnOf } from './book.js'

const STORAGE_KEY = 'openings-tree'
const LEGACY_KEY = 'openings-progress'
const RECORDED_PLIES = 30

// What the trainee has explored, for each colour: `edges` counts the moves played
// by either side at each position, and `ends` holds how lines finished.
export class Explorer {
  constructor(storage, book) {
    this.storage = storage
    const saved = storage.getItem(STORAGE_KEY)
    this.trees = saved ? JSON.parse(saved) : fromLegacy(JSON.parse(storage.getItem(LEGACY_KEY) ?? '{}'), book)
  }

  edges(color) { return this.trees[color].edges }
  ends(color) { return this.trees[color].ends }
  count(color, key, uci) { return this.edges(color)[key]?.[uci] ?? 0 }
  wins(color) { return Object.values(this.ends(color)).filter(r => r === 'won').length }

  // Records a game's history of { from, uci, key } from ply `start` onwards, and
  // its result once it has one.
  record(color, history, { start = 0, result = null } = {}) {
    const line = history.slice(0, RECORDED_PLIES)
    for (const { from, uci } of line.slice(start)) {
      const moves = (this.edges(color)[from] ??= {})
      moves[uci] = (moves[uci] ?? 0) + 1
    }
    if (result && line.length) this.ends(color)[line.at(-1).key] = result
    this.storage.setItem(STORAGE_KEY, JSON.stringify(this.trees))
  }
}

// Progress used to count only the trainee's own moves. The opponent's moves
// between them are those that join two recorded positions.
function fromLegacy(counts, book) {
  const trees = { w: { edges: {}, ends: {} }, b: { edges: {}, ends: {} } }
  const visits = key => Object.values(counts[key] ?? {}).reduce((a, b) => a + b, 0)
  const join = (edges, key) => {
    for (const { uci } of book.theory(key)) {
      const n = visits(applyUci(key, uci).key)
      if (n) (edges[key] ??= {})[uci] = n
    }
  }
  for (const [key, moves] of Object.entries(counts)) {
    const { edges } = trees[turnOf(key)]
    edges[key] = { ...moves }
    for (const uci of Object.keys(moves)) join(edges, applyUci(key, uci).key)
  }
  join(trees.b.edges, START)
  return trees
}
