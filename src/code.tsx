import { useEffect, useMemo, useState } from 'react'
import type { HLJSApi } from 'highlight.js'

let engine: HLJSApi | undefined
export async function loadSyntax() {
  engine = (await import('highlight.js/lib/common')).default
  return engine
}

export function CodeText({ text, language = 'Auto' }: { text: string; language?: string }) {
  const [syntax, set] = useState(engine)
  useEffect(() => {
    if (!syntax && language !== 'Plain text')
      void loadSyntax()
        .then(set)
        .catch(() => {})
  }, [syntax, language])
  const tokens = useMemo(() => {
    if (!syntax || language === 'Plain text') return
    if (language === 'Auto') return syntax.highlightAuto(text.slice(0, 20000)).language
    return syntax.getLanguage(language) ? language : undefined
  }, [syntax, text, language])
  const html = useMemo(() => {
    if (syntax && tokens) return syntax.highlight(text, { language: tokens, ignoreIllegals: true }).value
  }, [syntax, text, tokens])
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <span>{text}</span>
}
