import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Engine } from '../engine.js'

// Runs a UCI program as a child process.
export function spawnEngine(command = 'stockfish', args = []) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] })
  const engine = new Engine(line => child.stdin.write(line + '\n'))
  createInterface({ input: child.stdout }).on('line', line => engine.receive(line))
  child.on('exit', code => engine.fail(new Error(`${command} exited with ${code}`)))
  engine.quit = () => child.kill()
  return engine
}
