import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const MATE_CP = 10000

// A UCI engine as a function from a position to graded moves.
export class Engine {
  constructor(command = 'stockfish') {
    this.process = spawn(command, { stdio: ['pipe', 'pipe', 'inherit'] })
    this.lines = createInterface({ input: this.process.stdout })[Symbol.asyncIterator]()
    this.send('setoption name Hash value 64')
  }

  send(line) { this.process.stdin.write(line + '\n') }
  quit() { this.send('quit') }

  // { uci: cp } for the best `lines` moves (among `only`, if given), for the side to move.
  async grade(key, { lines, nodes, only = [] }) {
    this.send('ucinewgame')
    this.send(`setoption name MultiPV value ${lines}`)
    this.send(`position fen ${key} 0 1`)
    this.send(`go nodes ${nodes}` + (only.length ? ` searchmoves ${only.join(' ')}` : ''))
    const ranking = new Ranking()
    for (;;) {
      const { value: line, done } = await this.lines.next()
      if (done) throw new Error(`engine exited while grading ${key}`)
      if (line.startsWith('bestmove')) return ranking.latest
      ranking.read(line)
    }
  }
}

// The latest ranking the engine reported in full with exact scores. Moves change
// rank between reports, so lines from different reports cannot be mixed.
export class Ranking {
  latest = {}
  #report = []

  read(line) {
    const m = /multipv (\d+) score (cp|mate) (-?\d+)( \w+bound)?.* pv (\S+)/.exec(line)
    if (!m) return
    const [, rank, unit, score, bound, uci] = m
    if (rank === '1') this.#report = []
    const cp = unit === 'cp' ? Number(score) : Number(score) > 0 ? MATE_CP : -MATE_CP
    this.#report.push({ uci, cp, exact: !bound })
    if (this.#report.length >= Object.keys(this.latest).length && this.#report.every(l => l.exact)) {
      this.latest = Object.fromEntries(this.#report.map(l => [l.uci, l.cp]))
    }
  }
}
