import { useState } from 'react'
import { ArrowLeft, ExternalLink, Folder, Moon, PanelLeft, RotateCw, Sun } from 'lucide-react'
import { board } from './board.ts'
import { workspace, type Embed } from './workspace.ts'
import './bugs.css'

export default function EmbeddedPage({ project, page }: { project: string; page: Embed }) {
  const [reload, setReload] = useState(0)
  const theme = board.light ? '深色模式' : '浅色模式'
  return (
    <div className="bugs">
      <div className="bug-head bug-line">
        <button title="切换侧边栏" aria-label="切换侧边栏" onClick={() => {
          board.side = !board.side
          board.render()
        }}><PanelLeft /></button>
        <button title="返回画板" aria-label="返回画板" disabled={workspace.pending} onClick={() => workspace.showPage()}>
          <ArrowLeft />
        </button>
        <span className="bug-project">
          <span className="bug-brand"><img src="/favicon.png" alt="" />Whimsical<i>/</i></span>
          <Folder />
          <span className="bug-project-name" title={project}>{project}</span>
          <i>/</i>
        </span>
        <strong className="bug-project-name" title={page.name}>{page.name}</strong>
        <div className="spacer" />
        <button title="重新加载页面" aria-label="重新加载页面" onClick={() => setReload(value => value + 1)}>
          <RotateCw />
        </button>
        <a href={page.url} title="在新窗口打开" aria-label="在新窗口打开" target="_blank" rel="noopener noreferrer">
          <ExternalLink />
        </a>
        <button title={theme} aria-label={theme} onClick={() => {
          board.light = !board.light
          board.render()
        }}>{board.light ? <Moon /> : <Sun />}</button>
      </div>
      <iframe
        key={page.id + ':' + reload}
        title={page.name}
        src={page.url}
        referrerPolicy="no-referrer"
        sandbox="allow-forms allow-scripts allow-same-origin allow-modals allow-downloads"
      />
    </div>
  )
}
