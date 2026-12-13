import { z } from 'zod'

const text = z.string().max(16000).default('')
export function attachmentBytes(data: string) {
  const length = data.length - data.indexOf(',') - 1
  if (length % 4 !== 0) return Infinity
  return (length * 3) / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
}
const attachment = z.object({
  name: z.string().min(1).max(255),
  data: z
    .string()
    .max(7000000)
    .regex(
      /^data:(?:image\/(?:png|jpeg|webp)|text\/plain|application\/(?:json|octet-stream));base64,[a-zA-Z0-9+/]*={0,2}$/,
    ),
})
export const defaultPriority = 'P1'
export const report = z.object({
  title: z.string().trim().min(1).max(160),
  reporter: z.string().trim().min(1).max(60),
  priority: z.enum(['P0', 'P1', 'P2', 'P3']),
  description: text,
  steps: text,
  expected: text,
  actual: text,
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
  endpoint: z.string().max(2000).default(''),
  request: z.string().max(100000).default(''),
  response: z.string().max(100000).default(''),
  statusCode: z.string().max(10).default(''),
  attachments: z
    .array(attachment)
    .max(8)
    .refine((files) => files.reduce((sum, file) => sum + attachmentBytes(file.data), 0) <= 5 * 1024 * 1024)
    .default([]),
})
export type Report = z.infer<typeof report>
export const boardStatuses = ['pending', 'working', 'blocked', 'done'] as const
export type Status = (typeof boardStatuses)[number] | 'archived'
export type Activity = {
  time: number
  message: string
  status?: Status
  session?: string
  branch?: string
  files?: string[]
  tests?: string
  commit?: string
}
export type StatusChange = Activity & { status: Status }
export type Bug = Report & {
  id: number
  version: number
  created: number
  status: Status
  session: string | null
  branch: string | null
  history: Activity[]
}
export type Summary = Pick<
  Bug,
  | 'id'
  | 'version'
  | 'title'
  | 'priority'
  | 'reporter'
  | 'created'
  | 'status'
  | 'session'
  | 'branch'
  | 'endpoint'
  | 'method'
> & { attachmentCount: number; matches?: boolean }

export function statusHistory({ history, status }: Pick<Bug, 'history' | 'status'>) {
  function statusAt(index: number): Status {
    const item = history[index]
    if (item.status) return item.status

    // Legacy reports enter pending. Worker updates stay working until a
    // follow-up edit (blocked) or a verified fix followed by reopening (done).
    if (!item.session) return 'pending'
    const next = history[index + 1]
    // Archiving a completed report does not append a repair event.
    if (!next) return status === 'archived' ? 'done' : status
    if (next.session) return 'working'
    if (next.message.endsWith(' 更新了问题，等待核查')) return 'blocked'
    return item.tests ? 'done' : 'working'
  }
  const changes: StatusChange[] = []
  for (const [index, item] of history.entries()) {
    const resolved = statusAt(index)
    if (changes.at(-1)?.status !== resolved) changes.push({ ...item, status: resolved })
  }
  return changes
}

export function bugSearchTerm(query: string) {
  const term = query.trim().toLowerCase()
  return term === '#' ? '' : term
}

type SearchableBug = Pick<Bug, 'id' | 'title' | 'reporter' | 'endpoint'> &
  Partial<Pick<Bug, 'description' | 'request'>>

export function matchesBug(bug: SearchableBug, term: string) {
  if (!term) return true
  if (/^#\d+$/.test(term)) return bug.id === Number(term.slice(1))
  const needle = term.replace(/^#/, '')
  const summary = [`BUG-${bug.id}`, bug.title, bug.reporter, bug.endpoint].join(' ')
  return [summary, bug.description, bug.request].some((field) => field?.toLowerCase().includes(needle))
}
