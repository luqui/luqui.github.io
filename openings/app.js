import { BORDER_TYPE, Chessboard, INPUT_EVENT_TYPE } from './vendor/cm-chessboard/src/Chessboard.js'
import { MARKER_TYPE, Markers } from './vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from './vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import { Analyst } from './analyst.js'
import { Book, START, applyUci, boardAt, turnOf } from './book.js'
import { Engine, MATE_CP } from './engine.js'
import { Explorer } from './explorer.js'
import { Game, RECOVERY_MOVES, goodOptions } from './game.js'
import { drawTree } from './treeview.js'

const REPLY_DELAY_MS = 250
const REVEAL_DELAY_MS = 900
const SETTINGS_KEY = 'openings-settings'

const $ = id => document.getElementById(id)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
const colorName = color => (color === 'w' ? 'White' : 'Black')
const pawns = cp =>
  Math.abs(cp) >= MATE_CP ? (cp > 0 ? 'Mate' : '−Mate')
  : `${Math.round(cp / 10) < 0 ? '−' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`

function startEngine() {
  const worker = new Worker('vendor/stockfish/stockfish-19-lite-single.js')
  const engine = new Engine(line => worker.postMessage(line))
  worker.onmessage = ({ data }) => String(data).split('\n').forEach(line => engine.receive(line))
  worker.onerror = e => engine.fail(new Error(e.message || 'the engine could not load'))
  return engine
}

const settings = $('settings')
const savedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
settings.elements.color.value = savedSettings.color ?? 'random'
settings.elements.advantage.value = savedSettings.advantage ?? '200'

const book = new Book(await (await fetch('book.json')).json())
const analyst = new Analyst(book, startEngine())
const explorer = new Explorer(localStorage, book)

const board = new Chessboard($('board'), {
  position: START,
  assetsUrl: 'vendor/cm-chessboard/assets/',
  style: { borderType: BORDER_TYPE.none, pieces: { file: 'pieces/staunty.svg' }, animationDuration: 200 },
  extensions: [{ class: Markers, props: { autoMarkers: MARKER_TYPE.frame } }, { class: PromotionDialog }],
})

let game
let recoveries
let saved
let busy = false

function newGame() {
  const { color, advantage } = Object.fromEntries(new FormData(settings))
  recoveries = saved = 0
  const started = game = new Game({
    analyst,
    color: color === 'random' ? 'wb'[Math.floor(Math.random() * 2)] : color,
    advantage: Number(advantage),
    onMove: () => { if (game === started) render() },
  })
  say(`You play ${colorName(game.color)}.`)
  render()
  run(async () => {})
}

// Runs one trainee action, then the opponent's replies until it is the trainee's
// turn again. A new game abandons it.
async function run(action) {
  const current = game
  const live = () => game === current
  setBusy(true)
  try {
    await action()
    while (live() && !current.outcome && !current.myTurn) {
      await wait(REPLY_DELAY_MS)
      if (!live()) return
      const result = await current.reply()
      if (result === 'good' && !current.recovery) save(current, current.history)
      await follow(current, result)
    }
  } catch (error) {
    console.error(error)
    if (live()) say(`Something went wrong: ${error.message}`, 'bad')
  }
  if (!live()) return
  setBusy(false)
  render()
}

function setBusy(value) {
  busy = value
  document.body.classList.toggle('thinking', value)
}

const attempt = uci => run(async () => {
  const current = game
  const { key: from } = current
  const { key, san } = applyUci(from, uci)
  board.setPosition(key, true)
  const seen = explorer.count(current.color, from, uci)
  const at = current.review && current.reviewed.at
  const result = await current.play(uci)
  if (game !== current) return
  if (result === 'good') say(praise(current, san, seen), 'good')
  if (result === 'same') say(`${san} is what you played. Find something better.`, 'bad')
  if (result === 'repaired') {
    recoveries++
    saved = Math.min(saved, at)
    say(`${san} is better. Carry on from here.`, 'good')
  }
  await follow(current, result)
})

function praise({ recovery, history }, san, seen) {
  if (recovery) return `${san} works. Keep the pressure on.`
  if (!book.has(history.at(-1).from)) return `${san} is good.`
  return seen ? `${san} is good. Chosen ${plural(seen, 'time')} before.` : `${san} is good, and new to you.`
}

async function follow(current, result) {
  if (game !== current) return
  if (result === 'mistake') {
    const { san, cp, best, hold } = current.recovery
    const task = hold > 0 ? 'reach a stable advantage' : 'show that the advantage is gone'
    say(`${san} takes you from ${pawns(best)} to ${pawns(cp)}. Now play ${colorName(current.side)} and ${task}.`, 'bad')
  }
  if (result === 'slide') {
    const { moves, cp, highCp } = current.review
    say(`You slid from ${pawns(highCp)} to ${pawns(cp)} over ${moves.length} moves. Step back and improve one.`, 'bad')
  }
  if (result === 'recovered') {
    recoveries++
    say('You see why it was a mistake. Now find something better.', 'good')
    await wait(REVEAL_DELAY_MS)
  }
  if (result === 'over') save(current, playedLine(current), current.outcome.result)
  if (game === current) render()
}

function save(current, line, result) {
  if (game !== current) return
  explorer.record(current.color, line, { start: saved, result })
  saved = line.length
}

// The game up to the error that ended it, if one did.
const playedLine = ({ history, recovery, outcome }) =>
  recovery ? history.slice(0, recovery.at) : outcome.result === 'lost' && !outcome.culprit ? history.slice(0, -1) : history

function say(text, tone = '') {
  $('feedback').textContent = text
  $('feedback').className = tone
}

function render() {
  const { history, key, outcome, recovery, review } = game
  document.body.classList.toggle('red', !!(recovery || review))
  if (board.getOrientation() !== game.side) board.setOrientation(game.side)
  board.setPosition(key, true)
  board.removeMarkers(MARKER_TYPE.square)
  const last = history.at(-1)
  if (last) markMove(last.uci, MARKER_TYPE.square)
  board.removeMarkers(MARKER_TYPE.framePrimary)
  if (review) renderStepper(review)
  $('stepper').hidden = !review || !!outcome

  $('opening').textContent = [START, ...history.map(h => h.key)].map(k => book.name(k)).filter(Boolean).at(-1) ?? 'Openings'
  const line = document.createElement('span')
  line.textContent = history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  $('feedback').hidden = !!outcome
  $('result').hidden = !outcome
  if (outcome) renderOutcome()
  renderTree()
}

const markMove = (uci, type) => [uci.slice(0, 2), uci.slice(2, 4)].forEach(square => board.addMarker(type, square))

function renderStepper({ moves, cursor }) {
  const { at, uci, san } = game.reviewed
  $('reviewed').textContent = `You played ${Math.floor(at / 2) + 1}${at % 2 ? '…' : '.'} ${san}`
  $('step-back').disabled = cursor === 0
  $('step-forward').disabled = cursor === moves.length - 1
  markMove(uci, MARKER_TYPE.framePrimary)
}

function renderTree() {
  const { color, recovery, outcome } = game
  const line = recovery ? game.history.slice(0, recovery.at) : game.history
  const path = [START, ...line.map(h => h.key)]
  const here = path.at(-1)
  const choosing = !outcome && turnOf(here) === color && book.has(here)
  const options = choosing ? goodOptions(book, here, game.advantage) : []
  const found = options.filter(m => explorer.count(color, here, m.uci)).length
  drawTree($('tree'), { edges: explorer.edges(color), ends: explorer.ends(color), path, unfound: options.length - found })
  $('caption').textContent = [
    recovery && !outcome ? `Refute it: ${recovery.held} of ${RECOVERY_MOVES} moves held`
      : options.length ? `${found} of ${plural(options.length, 'good move')} found here`
      : outcome || book.has(here) ? '' : 'Out of theory',
    `${plural(explorer.wins(color), 'line')} won as ${colorName(color)}`,
  ].filter(Boolean).join(' · ')
}

function renderOutcome() {
  const { result, cp, better, culprit } = game.outcome
  const { recovery } = game
  $('eval').textContent = pawns(cp)
  $('reason').textContent =
    result === 'won' ? 'You win. Your advantage is stable.'
    : result === 'drawn' ? 'A draw, without a mistake.'
    : recovery ? `You lose. ${recovery.san} was a mistake${better ? `, and ${better} was the way to show it` : ''}.`
    : culprit ? `You lose. ${culprit.san} was your loosest move, and ${better} was better.`
    : 'You lose.'
  $('summary').textContent = [
    plural(Math.ceil((recovery ? recovery.at : game.history.length) / 2), 'move'),
    `${recoveries} recovered`,
  ].join(' · ')
}

const legalMoves = (from, to) =>
  boardAt(game.key).moves({ verbose: true }).filter(m => m.from === from && (!to || m.to === to))

board.enableMoveInput(event => {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted:
      return !busy && game.myTurn && legalMoves(event.squareFrom).length > 0
    case INPUT_EVENT_TYPE.validateMoveInput: {
      const [move, ...others] = legalMoves(event.squareFrom, event.squareTo)
      if (!move) return false
      if (!others.length) queueMicrotask(() => attempt(move.lan))
      else board.showPromotionDialog(event.squareTo, game.side, ({ piece }) => {
        const chosen = piece && [move, ...others].find(m => m.promotion === piece[1])
        if (chosen) attempt(chosen.lan)
      })
      return false
    }
  }
})

for (const [id, direction] of [['step-back', -1], ['step-forward', 1]]) {
  $(id).addEventListener('click', () => {
    if (busy) return
    game.step(direction)
    render()
  })
}
$('again').addEventListener('click', newGame)
$('new-game').addEventListener('click', newGame)
$('menu-button').addEventListener('click', () => $('menu').showModal())
$('menu').addEventListener('click', event => { if (event.target === $('menu')) $('menu').close() })
window.addEventListener('resize', renderTree)
settings.addEventListener('change', () => {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(new FormData(settings))))
  newGame()
})
newGame()
