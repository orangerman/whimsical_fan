import { useState } from 'react'
import { workspace } from './workspace.ts'
import { remote } from './remote.ts'
import { Btn, Glyph } from './icons.tsx'
import { Bug } from 'lucide-react'

export function ProjectPicker() {
  const [key, setKey] = useState('')
  const current = workspace.folder && 'remote' in workspace.folder ? workspace.folder.name : ''
  return (
    <>
      <strong>
        服务器项目
        {workspace.folders && remote.key && (
          <span>
            <Btn label="刷新项目" icon="rotate" size={15} onClick={() => workspace.connect(remote.key)} />
            <Btn label="新建项目" icon="plus" size={16} onClick={() => workspace.openServer()} />
          </span>
        )}
      </strong>
      {workspace.folders && remote.key ? (
        workspace.folders.length ? (
          <select
            aria-label="切换项目"
            value={current}
            onChange={event => workspace.openServer(event.target.value)}
          >
            {!current && <option value="" disabled>选择项目</option>}
            {workspace.folders.map(name => <option key={name}>{name}</option>)}
          </select>
        ) : (
          <button className="row" onClick={() => workspace.openServer()}>
            <Glyph name="folder" size={16} />新建第一个项目
          </button>
        )
      ) : (
        <form onSubmit={event => {
          event.preventDefault()
          void workspace.connect(key.trim() || remote.key)
          setKey('')
        }}>
          {!remote.key && (
            <input
              type="password"
              value={key}
              onChange={event => setKey(event.target.value)}
              placeholder="服务器访问密钥"
              aria-label="服务器访问密钥"
              required
            />
          )}
          <button>连接</button>
        </form>
      )}
      {current && <button className="row" onClick={() => window.open('?bugs=' + encodeURIComponent(current), '_blank', 'noopener')}>
        <Bug size={16} />Bug 看板
      </button>}
      {'showDirectoryPicker' in window && (
        <button className="row" onClick={() => workspace.openFolder()}>
          <Glyph name="local" size={16} />打开本地文件夹
        </button>
      )}
    </>
  )
}
