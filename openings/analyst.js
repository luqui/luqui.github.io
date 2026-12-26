import { boardAt, turnOf, other, winPercent } from './book.js'

const LINES = 6
const ORDINARY_MOVES = 4

// Chance of a human playing a move, by the expected score (percent) it gives up.
// Fitted to 150,000 moves by players rated 1600+: they lose more than 5 points on
// a quarter of their moves, and more than 20 on one in twenty.
export const humanWeight = loss => (1 + loss / 8) ** -2

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

function passed(key) {
  const [placement, turn, castling] = key.split(' ')
  return [placement, other(turn), castling, '-'].join(' ')
}

// Answers questions about positions, from the book where it can and the engine
// where it must. All evals are for the side to move.
export class Analyst {
  #lines = new Map()

  constructor(book, engine, { nodes = 200000 } = {}) {
    Object.assign(this, { book, engine, nodes })
  }

  // The best few moves, best first.
  lines(key) {
    if (!this.#lines.has(key)) this.#lines.set(key, this.#search(key, { lines: LINES, nodes: this.nodes }))
    return this.#lines.get(key)
  }

  async best(key) {
    return this.book.has(key) ? this.book.best(key) : (await this.lines(key))[0].cp
  }

  async judge(key, uci) {
    const known = (this.book.has(key) ? this.book.moves(key) : await this.lines(key)).find(m => m.uci === uci)
    const cp = known?.cp ?? (await this.#search(key, { lines: 1, nodes: this.nodes / 2, only: [uci] }))[0].cp
    return { cp, best: Math.max(cp, await this.best(key)) }
  }

  // A closer look at some moves, best first.
  compare(key, ucis) {
    const only = [...new Set(ucis)]
    return this.#search(key, { lines: only.length, nodes: 2 * this.nodes, only })
  }

  // A closer look at one move against the best one.
  async confirm(key, uci) {
    const [{ uci: bestUci }] = await this.lines(key)
    const moves = await this.compare(key, [bestUci, uci])
    return { cp: moves.find(m => m.uci === uci).cp, best: moves[0].cp, bestUci: moves[0].uci }
  }

  // An advantage of `cp` is stable when it survives any ordinary move, and even a pass.
  async isStable(key, cp) {
    if (boardAt(key).inCheck()) return false
    const ordinary = (await this.lines(key)).slice(0, ORDINARY_MOVES)
    if (ordinary.at(-1).cp < cp) return false
    const afterPass = boardAt(passed(key)).moves().length ? (await this.lines(passed(key)))[0].cp : 0
    return -afterPass >= cp
  }

  async humanMove(key, random) {
    const theory = this.book.theory(key)
    if (theory.length) return pickWeighted(theory, m => m.games, random).uci
    const moves = await this.#search(key, { lines: 12, nodes: this.nodes / 3 })
    const loss = m => winPercent(moves[0].cp) - winPercent(m.cp)
    return pickWeighted(moves, m => humanWeight(loss(m)), random).uci
  }

  async #search(key, options) {
    const evals = await this.engine.grade(key, { ...options, nodes: Math.round(options.nodes) })
    return Object.entries(evals).map(([uci, cp]) => ({ uci, cp })).sort((a, b) => b.cp - a.cp)
  }
}
