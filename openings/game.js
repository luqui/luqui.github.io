import { START, applyUci } from './book.js'

export const WINNING_CP = 100

// Largest acceptable drop in expected score (percent) from the best move.
export const TOLERANCE = { strict: 3, normal: 5, relaxed: 8 }

export const goodOptions = (book, key, tolerance) =>
  book.theory(key).filter(m => book.grade(key, m.uci).loss <= tolerance)

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

// One training game. `outcome` is null while playing, then
// { reason: 'advantage' | 'theory', cp } with cp from the trainee's side.
export class Game {
  constructor(book, { color, tolerance, random = Math.random }) {
    Object.assign(this, { book, color, tolerance, random })
    this.key = START
    this.history = []
    this.outcome = null
  }

  get myTurn() { return !this.outcome && this.key.split(' ')[1] === this.color }
  get options() { return goodOptions(this.book, this.key, this.tolerance) }

  // Tries the trainee's move. A rejected move leaves the game unchanged.
  play(uci) {
    const grade = this.book.grade(this.key, uci)
    if (grade.loss > this.tolerance) return { accepted: false, ...grade }
    this.#advance(uci, grade)
    const reason =
      grade.cp >= WINNING_CP ? 'advantage'
      : !this.book.has(this.key) || this.book.theory(this.key).length === 0 ? 'theory'
      : null
    if (reason) this.outcome = { reason, cp: grade.cp }
    return { accepted: true, ...grade }
  }

  reply() {
    const { uci } = pickWeighted(this.book.theory(this.key), m => m.games, this.random)
    this.#advance(uci, this.book.grade(this.key, uci))
    return uci
  }

  #advance(uci, { cp, loss }) {
    const { key, san } = applyUci(this.key, uci)
    this.history.push({ from: this.key, uci, san, cp, loss })
    this.key = key
  }
}
