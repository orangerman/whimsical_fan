import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

async function ensureService(base, forward) {
  // Probe before sending any drawing data. Only the read-only probe can be retried.
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const result = await forward('list_boards', {})
      if (!Array.isArray(result.boards)) throw Error('Unexpected list_boards response')
      return result
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED')
        throw Error(`Cannot reach Personal Board at ${base}. Check the port. ${error.message}`)
      if (attempt === 0) {
        const child = spawn(process.execPath, [process.argv[1], '--auto-started'], {
          detached: true,
          stdio: 'ignore',
        })
        await once(child, 'spawn')
        child.unref()
      }
      await delay(100)
    }
  }
  throw Error(`Personal Board failed to start at ${base}.`)
}

async function openBoard(base, forward, boards) {
  const openId = randomUUID()
  const url = base + '/#board=' + openId
  const previous = new Set(boards.map((board) => board.session))
  try {
    await promisify(execFile)(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { timeout: 5000 })
  } catch {
    throw Error(`Open ${url} in a browser, then call list_boards.`)
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    await delay(200)
    const result = await forward('list_boards', {})
    const added = result.boards.filter((board) => !previous.has(board.session))
    const match = added.find((board) => board.openId === openId)
    if (match) return { session: match.session, name: match.name }
    // Already-running servers from before plugin support lack the openId field.
    if (added.length === 1 && !('openId' in added[0])) return added[0]
  }
  throw Error(`New board at ${base} not identified. Check list_boards before opening another tab.`)
}

export function pluginDispatch(base, forward) {
  return async (tool, args) => {
    const result = await ensureService(base, forward)
    if (tool === 'list_boards') return result
    if (tool === 'open_board') return openBoard(base, forward, result.boards)
    return forward(tool, args)
  }
}
