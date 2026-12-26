import { START, applyUci, boardAt, other, turnOf } from './book.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2

// An advantage is won at `advantage` centipawns, and lost again only below half of it.
export const keptAdvantage = advantage => advantage / 2

// What a move throws away: 'even' if it hands over a significant advantage,
// 'advantage' if it gives up one's own, or null if it is acceptable.
export function fault({ cp, best }, advantage, ahead) {
  if (cp <= -advantage && best > -advantage) return 'even'
  if (ahead && cp < keptAdvantage(advantage) && best >= keptAdvantage(advantage)) return 'advantage'
  return null
}

export const goodOptions = (book, key, advantage) => {
  const best = book.best(key)
  return book.theory(key).filter(m => !fault({ cp: m.cp, best }, advantage, best >= advantage))
}

// What the refuting side must reach (`goal`) and must not drop below (`floor`).
const refutation = (thrown, advantage) => thrown === 'even'
  ? { goal: advantage, floor: keptAdvantage(advantage) }
  : { goal: -keptAdvantage(advantage), floor: -advantage }

// One training game. The trainee plays `color` until a mistake. A mistake starts a
// recovery: the trainee takes the other side and must refute it to take it back.
//
// `outcome` is null, or { result: 'won' | 'lost' | 'drawn', cp }, cp from the
// trainee's current side. The caller alternates play() with reply().
export class Game {
  constructor({ analyst, color, advantage, random = Math.random, onMove = () => {} }) {
    Object.assign(this, { analyst, color, advantage, random, onMove })
    this.history = []
    this.ahead = false
    this.recovery = null
    this.outcome = null
  }

  get key() { return this.history.at(-1)?.key ?? START }
  get side() { return this.recovery ? other(this.color) : this.color }
  get myTurn() { return !this.outcome && turnOf(this.key) === this.side }

  // Plays the trainee's move. Resolves to 'good', 'mistake', 'recovered', or 'over'.
  async play(uci) {
    const from = this.key
    let verdict = await this.analyst.judge(from, uci)
    if (this.#fault(verdict)) verdict = await this.analyst.confirm(from, uci)
    const thrown = this.#fault(verdict)
    this.#advance(uci)
    if (this.recovery) {
      if (thrown) return this.#end('lost', verdict.cp, applyUci(from, verdict.bestUci).san)
      this.recovery.held++
      return this.#isTerminal() ? this.#resume() : 'good'
    }
    if (thrown) return this.#isTerminal() ? this.#end('lost', verdict.cp) : this.#refute(thrown, verdict)
    if (boardAt(this.key).isCheckmate()) return this.#end('won', verdict.cp)
    return this.#isTerminal() ? this.#end('drawn', 0) : 'good'
  }

  // Plays the opponent's move and takes stock. Same results as play(). A reply that
  // exposes a mistake is never played, because finding it is the trainee's task.
  async reply() {
    if (this.recovery) {
      this.#advance((await this.analyst.lines(this.key))[0].uci)
      if (boardAt(this.key).isCheckmate()) return this.#end('lost', -Infinity)
      return this.#isTerminal() || await this.#isRefuted() ? this.#resume() : 'good'
    }
    const uci = await this.analyst.humanMove(this.key, this.random)
    const { key } = applyUci(this.key, uci)
    const board = boardAt(key)
    const cp = board.isCheckmate() ? -Infinity : board.isGameOver() ? 0 : await this.analyst.best(key)
    if (cp <= -this.advantage && this.history.length) return this.#refute('even', { cp, best: null })
    const stable = cp >= this.advantage && await this.analyst.isStable(key, this.advantage)
    this.#advance(uci)
    if (this.#isTerminal()) return this.#end('drawn', 0)
    if (cp >= this.advantage) this.ahead = true
    else if (cp < keptAdvantage(this.advantage)) this.ahead = false
    return stable ? this.#end('won', cp) : 'good'
  }

  #fault(verdict) {
    if (!this.recovery) return fault(verdict, this.advantage, this.ahead)
    const { floor } = this.recovery
    return verdict.cp < floor && verdict.best >= floor ? 'refutation' : null
  }

  async #isRefuted() {
    const { goal, floor, held } = this.recovery
    if (held >= RECOVERY_MOVES) return true
    if (held < MIN_RECOVERY_MOVES) return false
    const cp = await this.analyst.best(this.key)
    // No move keeps the edge, although the trainee has made no error.
    if (cp < floor) return true
    return cp >= goal && this.analyst.isStable(this.key, goal)
  }

  // The mistake is the last move in the history.
  #refute(thrown, { cp, best }) {
    this.recovery = { ...refutation(thrown, this.advantage), thrown, cp, best, held: 0, at: this.history.length - 1, san: this.history.at(-1).san }
    return 'mistake'
  }

  #resume() {
    this.history.length = this.recovery.at
    this.recovery = null
    return 'recovered'
  }

  #advance(uci) {
    this.history.push({ from: this.key, uci, ...applyUci(this.key, uci) })
    this.onMove()
  }

  #isTerminal() {
    const board = boardAt(this.key)
    return board.isGameOver() || this.history.filter(h => h.key === this.key).length >= 3
  }

  #end(result, cp, better) {
    this.outcome = { result, cp, better }
    return 'over'
  }
}
