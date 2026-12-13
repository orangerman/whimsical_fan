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
export type Status = 'pending' | 'working' | 'blocked' | 'done'
export type Activity = {
  time: number
  message: string
  session?: string
  files?: string[]
  tests?: string
  commit?: string
}
export type Bug = Report & {
  id: number
  version: number
  created: number
  status: Status
  session: string | null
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
  | 'endpoint'
  | 'method'
> & { message: string }
