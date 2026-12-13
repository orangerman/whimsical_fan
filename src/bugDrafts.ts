import type { Report } from './bugs.ts'

// A file read or a submission can finish after the form has been remounted.
// Keep its state with the board view and notify the currently mounted form.
function draft<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    update(patch: Partial<T>) {
      state = { ...state, ...patch }
      for (const listener of listeners) listener()
    },
  }
}

export function createAttachmentDraft(files: Report['attachments']) {
  return {
    ...draft({ files, reading: false, error: '' }),
    queue: [] as File[][],
  }
}

export type AttachmentDraft = ReturnType<typeof createAttachmentDraft>
export type ReplyDraft = { text: string; input: AttachmentDraft }
export const defaultPriority = 'P2'
const emptyQuick = { submission: '', title: '', priority: defaultPriority }

export function createBoardDrafts() {
  const state = draft({ ...emptyQuick, busy: false })
  return {
    ...state,
    replies: new Map<number, ReplyDraft>(),
    resetQuick: () => state.update(emptyQuick),
    setBusy: (busy: boolean) => state.update({ busy }),
  }
}

export type BugBoardDrafts = ReturnType<typeof createBoardDrafts>
