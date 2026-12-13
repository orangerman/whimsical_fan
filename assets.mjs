import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import express from 'express'

const commit = /^[a-f0-9]{40}$/
const hashedAsset = /^[\w.-]+-[\w-]{8}\.(js|css|woff2?)$/

export async function staticRoutes(root) {
  const router = express.Router()
  router.use(express.static(join(root, 'dist')))

  // Tabs opened before a release switch still import chunks by their original hash.
  const releases = dirname(root)
  const current = basename(root)
  if (basename(releases) !== 'releases' || !commit.test(current)) return router

  const assets = new Map()
  for (const release of await readdir(releases, { withFileTypes: true })) {
    if (!release.isDirectory() || release.name === current || !commit.test(release.name)) continue
    const dir = join(releases, release.name, 'dist', 'assets')
    // A release may still be building or have been pruned.
    const files = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const file of files) {
      if (file.isFile() && hashedAsset.test(file.name)) assets.set(file.name, dir)
    }
  }
  router.get('/assets/:file', (req, res, next) => {
    const dir = assets.get(req.params.file)
    if (!dir) return next()
    res.sendFile(req.params.file, { root: dir })
  })
  return router
}
