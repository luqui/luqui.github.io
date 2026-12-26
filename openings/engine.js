export const MATE_CP = 10000

// A UCI engine as a function from a position to graded moves. The owner connects
// it to a process or worker: `send` takes commands, and output goes to `receive`.
export class Engine {
  #jobs = []
  #failure = null

  constructor(send) { this.send = send }

  // { uci: cp } for the best `lines` moves (among `only`, if given), for the side to move.
  grade(key, { lines, nodes, only = [] }) {
    return new Promise((resolve, reject) => {
      if (this.#failure) return reject(this.#failure)
      const commands = [
        'ucinewgame',
        `setoption name MultiPV value ${lines}`,
        `position fen ${key} 0 1`,
        `go nodes ${nodes}` + (only.length ? ` searchmoves ${only.join(' ')}` : ''),
      ]
      this.#jobs.push({ commands, resolve, reject, ranking: new Ranking() })
      if (this.#jobs.length === 1) this.#start()
    })
  }

  receive(line) {
    const job = this.#jobs[0]
    if (!job) return
    if (!line.startsWith('bestmove')) return job.ranking.read(line)
    this.#jobs.shift()
    job.resolve(job.ranking.latest)
    if (this.#jobs.length) this.#start()
  }

  fail(error) {
    this.#failure = error
    this.#jobs.splice(0).forEach(job => job.reject(error))
  }

  #start() { this.#jobs[0].commands.forEach(c => this.send(c)) }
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
