import { START, applyUci, boardAt, centipawns, other, turnOf, winPercent } from './book.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2
// The smallest gain in expected score (percent) that counts as an improvement.
const IMPROVEMENT = 1

// The expected score (percent) that `advantage` centipawns is worth from level.
const worth = advantage => winPercent(advantage) - 50

// Whether standing at `cp` has given away the significant amount since a high point
// of `high` percent. Whoever still has a significant advantage has given nothing away.
export const givesAway = (high, cp, advantage) =>
  cp < advantage && high - winPercent(cp) >= worth(advantage) - 1e-9

export const goodOptions = (book, key, advantage) => {
  const best = winPercent(book.best(key))
  return book.theory(key).filter(m => !givesAway(best, m.cp, advantage))
}

// One training game. The trainee plays `color`, and errs by giving away `advantage`
// centipawns' worth since the high point of the game.
// - One move that loses it all is a mistake. The trainee takes the other side and
//   must refute it (`recovery`) to take it back.
// - Several moves are a slide. The trainee steps back through them (`review`) and
//   must improve one, to continue from there.
//
// `outcome` is null, or { result: 'won' | 'lost' | 'drawn', cp }, cp from the
// trainee's current side. The caller alternates play() with reply().
export class Game {
  #history = []
  #high = { percent: 0, cp: null, at: 0 }

  constructor({ analyst, color, advantage, random = Math.random, onMove = () => {} }) {
    Object.assign(this, { analyst, color, advantage, random, onMove })
    this.recovery = null
    this.review = null
    this.outcome = null
  }

  // The moves up to the position on the board.
  get history() { return this.review ? this.#history.slice(0, this.reviewed.at) : this.#history }
  get key() { return this.history.at(-1)?.key ?? START }
  get side() { return this.recovery ? other(this.color) : this.color }
  get myTurn() { return !this.outcome && turnOf(this.key) === this.side }

  // The move being reconsidered.
  get reviewed() { return this.review.moves[this.review.cursor] }

  step(direction) {
    const { moves, cursor } = this.review
    this.review.cursor = Math.min(Math.max(cursor + direction, 0), moves.length - 1)
  }

  // Plays the trainee's move. Resolves to
  // - 'good' or 'over'
  // - 'mistake' or 'slide', which start a recovery or a review
  // - 'recovered' or 'repaired', which end them
  // - 'same' for repeating the move under review, which changes nothing.
  async play(uci) {
    if (this.recovery) return this.#refute(uci)
    if (this.review) return this.#improve(uci)
    const { key } = this
    let verdict = await this.analyst.judge(key, uci)
    if (this.#isError(verdict)) verdict = await this.analyst.confirm(key, uci)
    const { cp, best } = verdict
    const isError = this.#isError(verdict)
    if (winPercent(best) > this.#high.percent) this.#setHigh(best, this.#history.length)
    this.#advance(uci, { best, reached: winPercent(cp) })
    if (isError) return this.#isTerminal() ? this.#end('lost', cp) : this.#punish(cp)
    return this.#settle(cp, 'good')
  }

  // Plays the opponent's move and takes stock. Same results as play(). A reply that
  // exposes an error is never played, because finding it is the trainee's task.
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
    const mine = this.#history.at(-1)
    if (mine) mine.reached = Math.min(mine.reached, winPercent(cp))
    if (mine && givesAway(this.#high.percent, cp, this.advantage)) return this.#punish(cp)
    const stable = cp >= this.advantage && await this.analyst.isStable(key, this.advantage)
    this.#advance(uci)
    if (board.isCheckmate()) return this.#end('lost', cp)
    if (this.#isTerminal()) return this.#end('drawn', 0)
    return stable ? this.#end('won', cp) : 'good'
  }

  #isError({ cp, best }) {
    return givesAway(Math.max(this.#high.percent, winPercent(best)), cp, this.advantage)
  }

  #setHigh(cp, at) { this.#high = { percent: winPercent(cp), cp, at } }

  // The trainee's last move brought the eval down to `cp`.
  #punish(cp) {
    const last = this.#history.at(-1)
    last.reached = winPercent(cp)
    const alone = this.#high.at === this.#history.length - 1
    if (alone || givesAway(winPercent(last.best), cp, this.advantage)) {
      const kept = centipawns(100 - winPercent(cp) - worth(this.advantage) / 2)
      this.recovery = {
        san: last.san, cp, best: last.best, held: 0, at: this.#history.length - 1,
        // The refuting side must keep at least half of what the mistake gave it.
        hold: Math.min(this.advantage, kept),
      }
      return 'mistake'
    }
    const moves = this.#history
      .map(({ uci, san, best, reached }, at) => ({ at, uci, san, loss: winPercent(best) - reached }))
      .filter(({ at }) => at >= this.#high.at && (at - this.#high.at) % 2 === 0)
    this.review = { moves, cursor: moves.length - 1, cp, highCp: this.#high.cp }
    return 'slide'
  }

  async #refute(uci) {
    const { key, recovery } = this
    const fails = ({ cp, best }) => cp < recovery.hold && best >= recovery.hold
    let verdict = await this.analyst.judge(key, uci)
    if (fails(verdict)) verdict = await this.analyst.confirm(key, uci)
    this.#advance(uci)
    if (fails(verdict)) return this.#end('lost', verdict.cp, { better: applyUci(key, verdict.bestUci).san })
    recovery.held++
    return this.#isTerminal() ? this.#resume() : 'good'
  }

  async #isRefuted() {
    const { hold, held } = this.recovery
    if (held >= RECOVERY_MOVES) return true
    if (held < MIN_RECOVERY_MOVES) return false
    const cp = await this.analyst.best(this.key)
    // No move keeps the edge, although the trainee has made no error.
    if (cp < hold) return true
    return this.analyst.isStable(this.key, hold)
  }

  #resume() {
    this.#history.length = this.recovery.at
    this.recovery = null
    return 'recovered'
  }

  async #improve(uci) {
    const { key, reviewed, review } = this
    if (uci === reviewed.uci) return 'same'
    const moves = await this.analyst.compare(key, [reviewed.uci, uci])
    const [before, after] = [reviewed.uci, uci].map(u => moves.find(m => m.uci === u).cp)
    if (winPercent(after) - winPercent(before) < IMPROVEMENT) {
      const culprit = review.moves.reduce((a, b) => (b.loss > a.loss ? b : a))
      const from = this.#history[culprit.at].from
      const better = applyUci(from, (await this.analyst.lines(from))[0].uci).san
      return this.#end('lost', review.cp, { culprit, better })
    }
    this.#history.length = reviewed.at
    this.review = null
    this.#advance(uci, { best: after, reached: winPercent(after) })
    this.#setHigh(after, this.#history.length - 1)
    return this.#settle(after, 'repaired')
  }

  #settle(cp, result) {
    if (boardAt(this.key).isCheckmate()) return this.#end('won', cp)
    return this.#isTerminal() ? this.#end('drawn', 0) : result
  }

  // `best` is the eval before a trainee's move, and `reached` the expected score after it.
  #advance(uci, judged = {}) {
    this.#history.push({ from: this.key, uci, ...applyUci(this.key, uci), ...judged })
    this.onMove()
  }

  #isTerminal() {
    return boardAt(this.key).isGameOver() || this.#history.filter(h => h.key === this.key).length >= 3
  }

  #end(result, cp, details = {}) {
    this.outcome = { result, cp, ...details }
    return 'over'
  }
}
