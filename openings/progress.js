const STORAGE_KEY = 'openings-progress'

// Progress means a count of accepted choices per (position, move).
export class Progress {
  constructor(storage) {
    this.storage = storage
    this.counts = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
  }

  count(key, uci) { return this.counts[key]?.[uci] ?? 0 }

  record(key, uci) {
    const isNew = this.count(key, uci) === 0
    this.counts[key] = { ...this.counts[key], [uci]: this.count(key, uci) + 1 }
    this.storage.setItem(STORAGE_KEY, JSON.stringify(this.counts))
    return isNew
  }

  // Times each option was chosen, most-chosen first, so slot order reveals nothing.
  slots(key, options) {
    return options.map(m => this.count(key, m.uci)).sort((a, b) => b - a)
  }
}
