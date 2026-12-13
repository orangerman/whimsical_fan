const keyName = 'board.workspaceKey'
export class MissingBugResource extends Error {}

export const remote = {
  get key() {
    return localStorage.getItem(keyName) || ''
  },
  async request(parts: string[], options: RequestInit = {}, key: string = localStorage.getItem(keyName) || ''): Promise<Response> {
    const path = parts.map(encodeURIComponent).join('/')
    const response = await fetch('/api/workspaces/' + path, {
      ...options,
      headers: { ...options.headers, Authorization: 'Bearer ' + key },
      cache: 'no-store',
    })
    if (response.status === 401) {
      localStorage.removeItem(keyName)
      throw Error('访问密钥无效，请重新连接')
    }
    if (parts[1] === 'embeds' && !response.ok) {
      if (response.status === 400) throw Error('请填写页面名称和有效的 HTTP 或 HTTPS 地址，地址中不能包含账号密码')
      if (response.status === 409) throw Error('本项目已有同名页面')
      if (response.status === 412 || response.status === 404) throw Error('嵌入页面已更改或移除，请刷新侧栏')
      throw Error('无法读写项目的嵌入页面，请检查配置后重试')
    }
    if (parts[1] === 'bugs' && !response.ok) {
      if (parts[2] === 'boards' && (parts.length === 3 || options.method === 'PATCH') && response.status === 409)
        throw Error('看板名称已存在')
      if (['archive', 'notices'].includes(parts[4]) && response.status === 409) throw Error('问题已更新，请核对后重试')
      if (response.status === 409) throw Error('问题已更新，请关闭详情后重新打开')
      if (response.status === 413) throw Error('附件过大，请缩小后重试')
      if (response.status === 400) throw Error('请检查字段长度和附件格式')
      if (response.status === 404) throw new MissingBugResource('项目、看板或问题不存在，请刷新侧栏')
    }
    if (response.status === 409) throw Error(parts.length === 1 ? '项目名称已存在' : '名称已存在')
    if (response.status === 412) throw Error('画板标题已更改，请重新打开画板')
    if (response.status === 413) throw Error('画板文件超过 64 MB')
    if (response.status === 404) throw Error('工作区或画板不存在，请刷新列表')
    if (response.status === 400) throw Error('请检查名称或画板格式')
    if (!response.ok) throw Error('服务器操作失败，请重试')
    return response
  },
  async connect(key: string): Promise<string[]> {
    const response = await remote.request([], {}, key)
    const folders = await response.json()
    localStorage.setItem(keyName, key)
    return folders
  },
  async save(folder: string, name: string, body: string, create: boolean): Promise<void> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (create) headers['If-None-Match'] = '*'
    await remote.request([folder, name], { method: 'PUT', headers, body })
  },
}
