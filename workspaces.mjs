import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import express from 'express'
import { bugRoutes } from './bugs.mjs'

export function validName(name) {
  return name && name === name.trim() && !name.startsWith('.') &&
    !/[\\/:*?"<>|\x00-\x1f]/.test(name) && Buffer.byteLength(name) <= 240
}

function boardName(name) {
  return validName(name) && name.endsWith('.board.json')
}

async function entries(path, directories) {
  const files = await readdir(path, { withFileTypes: true })
  return files.filter(entry => directories
    ? entry.isDirectory() && validName(entry.name)
    : entry.isFile() && boardName(entry.name)
  ).map(entry => entry.name).sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }))
}

async function readBoard(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!(await file.stat()).isFile()) throw Object.assign(Error('Invalid board'), { status: 404 })
    return await file.readFile()
  } finally {
    await file.close()
  }
}

// Read changed boards one at a time: a single file can contain 64 MB of attachments.
async function listBoards(folder, cache) {
  const boards = []
  const previous = cache.get(folder)
  const current = new Map()
  for (const name of await entries(folder, false)) {
    const path = join(folder, name)
    let title
    try {
      const { ino, ctimeMs, size } = await lstat(path)
      const saved = previous?.get(name)
      if (saved?.ino === ino && saved.ctimeMs === ctimeMs) {
        title = saved.title
      } else if (size <= 64 * 1024 * 1024) {
        const value = JSON.parse(await readBoard(path))?.scene?.name
        if (typeof value === 'string') title = value
      }
      current.set(name, { ino, ctimeMs, title })
    } catch (error) {
      if (error.code === 'ENOENT') continue
      // A damaged or unreadable board can still be identified by its filename.
    }
    boards.push({ name, title })
  }
  cache.set(folder, current)
  return boards
}

// Publish only complete files. Creating a board must never replace an existing one.
async function publish(folder, path, contents, create) {
  const temp = join(folder, '.' + randomUUID())
  await writeFile(temp, contents, { flag: 'wx', mode: 0o600 })
  try {
    if (create) await link(temp, path)
    else {
      if (!(await lstat(path)).isFile()) throw new Error('Invalid board')
      await rename(temp, path)
    }
  } finally {
    await unlink(temp).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
  }
}

async function syncFilename(folder, path, title) {
  const name = title + '.board.json'
  if (!validName(name) || title !== title.trim()) throw Object.assign(Error('Invalid name'), { status: 400 })
  const board = JSON.parse((await readBoard(path)).toString())
  if (board?.scene?.name !== title) throw Object.assign(Error('Board title changed'), { status: 412 })
  const target = join(folder, name)
  if (target === path) return
  const files = await entries(folder, false)
  if (files.some(file => join(folder, file) !== path && file.toLowerCase() === name.toLowerCase()))
    throw Object.assign(Error('Name taken'), { status: 409 })

  // link fails if another file already owns the name, unlike rename.
  await link(path, target)
  try {
    await unlink(path)
  } catch (error) {
    await unlink(target)
    throw error
  }
}

export async function workspaceRoutes(root, keyFile) {
  const router = express.Router()
  if (!root || !keyFile) return router.use((req, res) => res.sendStatus(404))
  const key = (await readFile(keyFile, 'utf8')).trim()
  if (key.length < 20) throw Error('Workspace access key is too short')
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (!(await lstat(root)).isDirectory()) throw Error('Invalid workspace directory')
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.headers.authorization !== 'Bearer ' + key) return res.sendStatus(401)
    next()
  })
  router.get('/', async (req, res) => res.json(await entries(root, true)))
  router.param('folder', async (req, res, next, name) => {
    if (!validName(name)) return res.sendStatus(400)
    res.locals.folder = join(root, name)
    const creating = req.method === 'POST' && req.route.path === '/:folder'
    if (!creating && !(await lstat(res.locals.folder)).isDirectory()) return res.sendStatus(404)
    next()
  })
  router.post('/:folder', async (req, res) => {
    await mkdir(res.locals.folder, { mode: 0o700 })
    res.sendStatus(201)
  })
  router.get('/:folder', async (req, res) => res.json(await entries(res.locals.folder, false)))
  const titles = new Map()
  router.get('/:folder/boards', async (req, res) => res.json(await listBoards(res.locals.folder, titles)))
  bugRoutes(router)
  router.param('file', (req, res, next, name) => {
    if (!boardName(name)) return res.sendStatus(400)
    res.locals.path = join(res.locals.folder, name)
    next()
  })
  router.get('/:folder/:file', async (req, res) => {
    res.type('json').send(await readBoard(res.locals.path))
  })
  // Keep a save or delete from replacing the source between link and unlink.
  const writes = new Map()
  async function modify(folder, action) {
    const previous = writes.get(folder)
    const current = (previous ?? Promise.resolve()).then(action, action)
    writes.set(folder, current)
    try {
      await current
    } finally {
      if (writes.get(folder) === current) writes.delete(folder)
    }
  }
  router.patch('/:folder/:file', express.json({ limit: '4kb' }), async (req, res) => {
    const { folder, path } = res.locals
    const title = req.body?.title
    if (typeof title !== 'string') return res.sendStatus(400)
    await modify(folder, () => syncFilename(folder, path, title))
    res.sendStatus(204)
  })
  router.delete('/:folder/:file', async (req, res) => {
    const { folder, path } = res.locals
    await modify(folder, async () => {
      if (!(await lstat(path)).isFile()) return res.sendStatus(404)
      await unlink(path)
      res.sendStatus(204)
    })
  })
  router.put('/:folder/:file', express.json({ limit: '64mb' }), async (req, res) => {
    const data = req.body
    if (data?.version !== 1 || typeof data.scene?.name !== 'string' ||
        !Array.isArray(data.scene.items) || !Array.isArray(data.slides) ||
        !['diagram', 'wireframe', 'card'].includes(data.mode)) return res.sendStatus(400)
    const create = req.headers['if-none-match'] === '*'
    const { folder, path } = res.locals
    await modify(folder, () => publish(folder, path, JSON.stringify(data), create))
    res.sendStatus(create ? 201 : 204)
  })
  router.use((error, req, res, next) => {
    if (error.code === 'EEXIST') return res.sendStatus(409)
    if (['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error.code)) return res.sendStatus(404)
    res.sendStatus(error.status || 500)
  })
  router.use((req, res) => res.sendStatus(404))
  return router
}
