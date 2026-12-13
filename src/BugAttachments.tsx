import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronLeft, ChevronRight, Download, Paperclip, Scan, X, ZoomIn, ZoomOut } from 'lucide-react'
import { createAttachmentDraft, type AttachmentDraft } from './bugDrafts.ts'
import { attachmentBytes, type Report } from './bugs.ts'

type Files = Report['attachments']
type Preview = { images: Files; start: number }

function readFile(file: File): Promise<Report['attachments'][number]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('读取附件失败'))
    reader.onload = () => {
      const raw = String(reader.result)
      const mime = ['image/png', 'image/jpeg', 'image/webp', 'application/json', 'text/plain'].includes(
        file.type,
      )
        ? file.type
        : 'application/octet-stream'
      resolve({ name: file.name, data: 'data:' + mime + ';base64,' + raw.slice(raw.indexOf(',') + 1) })
    }
    reader.readAsDataURL(file)
  })
}

export function useAttachmentInput(initial: Files | AttachmentDraft, existing: Files = []) {
  const [input] = useState(() => Array.isArray(initial) ? createAttachmentDraft(initial) : initial)
  const state = useSyncExternalStore(input.subscribe, input.snapshot)
  const { queue } = input
  function replaceFiles(files: Files) {
    input.update({ files })
  }
  function setError(error: string) {
    input.update({ error })
  }
  async function add(added: File[]) {
    if (!added.length) return
    queue.push(added)
    if (queue.length > 1) return
    input.update({ reading: true, error: '' })
    while (queue.length) {
      const batch = queue[0]
      const all = [...existing, ...input.snapshot().files]
      try {
        const bytes =
          all.reduce((sum, f) => sum + attachmentBytes(f.data), 0) +
          batch.reduce((sum, f) => sum + f.size, 0)
        if (all.length + batch.length > 8 || bytes > 5 * 1024 * 1024)
          throw Error('最多 8 个附件，合计不超过 5 MB')
        const loaded = await Promise.all(batch.map(readFile))
        replaceFiles([...input.snapshot().files, ...loaded])
      } catch (e) {
        setError((e as Error).message)
      }
      queue.shift()
    }
    input.update({ reading: false })
  }
  return { ...state, input, replaceFiles, add, setError }
}

export function BugAttachments({ files, remove }: { files: Files; remove?: (index: number) => void }) {
  const [preview, setPreview] = useState<Preview>()
  if (!files.length) return null
  const images = files.filter((file) => file.data.startsWith('data:image/'))
  return (
    <div className="bug-attachments">
      {files.map((file, index) => {
        const imageIndex = images.indexOf(file)
        const filename = <span title={file.name}>{file.name}</span>
        return (
          <div className="attachment bug-line" key={index}>
            {imageIndex >= 0 && (
              <>
                <button
                  className="attachment-thumb"
                  type="button"
                  aria-label={'预览 ' + file.name}
                  aria-haspopup="dialog"
                  onClick={() => setPreview({ images, start: imageIndex })}
                >
                  <img src={file.data} alt={file.name} />
                </button>
                {filename}
              </>
            )}
            <a href={file.data} download={file.name} aria-label={'下载 ' + file.name}>
              {imageIndex < 0 && <><Paperclip />{filename}</>}
              <Download />
              下载
            </a>
            {remove && (
              <button type="button" aria-label="移除附件" title={'移除 ' + file.name} onClick={() => remove(index)}>
                <X />
              </button>
            )}
          </div>
        )
      })}
      {preview && <ImagePreview {...preview} close={() => setPreview(undefined)} />}
    </div>
  )
}

const zoomSteps = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]

function ImagePreview({ images, start, close }: Preview & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [index, setIndex] = useState(start)
  const [zoom, setZoom] = useState<number>()
  const [{ width, fit }, setSize] = useState({ width: 0, fit: 1 })
  const [failed, setFailed] = useState(false)
  const { name, data } = images[index]
  const scale = Math.max(zoom ?? 0, fit)
  const larger = zoomSteps.find((step) => step > scale)
  const smaller = zoomSteps.findLast((step) => step < scale && step > fit)

  function measure() {
    const { naturalWidth, naturalHeight } = image.current!
    if (!naturalWidth) return
    const { clientWidth, clientHeight } = viewport.current!
    setSize({ width: naturalWidth, fit: Math.min(1, clientWidth / naturalWidth, clientHeight / naturalHeight) })
  }

  useLayoutEffect(() => {
    dialog.current!.showModal()
    const observer = new ResizeObserver(measure)
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(measure, [index])

  function navigate(offset: number) {
    setIndex((index + offset + images.length) % images.length)
    setZoom(undefined)
    setFailed(false)
  }

  return (
    <dialog
      ref={dialog}
      className="bug-preview"
      aria-label="图片预览"
      onClose={close}
      // Let Esc close this native dialog without cancelling the surrounding report.
      onCancel={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (images.length < 2) return
        if (event.key === 'ArrowLeft') navigate(-1)
        else if (event.key === 'ArrowRight') navigate(1)
        else return
        event.preventDefault()
      }}
    >
      <div className="bug-line preview-tools">
        {images.length > 1 && (
          <div className="bug-line">
            <button type="button" aria-label="上一张" title="上一张 (←)" onClick={() => navigate(-1)}>
              <ChevronLeft />
            </button>
            <span aria-live="polite">{index + 1} / {images.length}</span>
            <button type="button" aria-label="下一张" title="下一张 (→)" onClick={() => navigate(1)}>
              <ChevronRight />
            </button>
          </div>
        )}
        <strong title={name}>{name}</strong>
        {!failed && (
          <div className="bug-line preview-zoom">
            {/* Keep focus at the zoom limits so arrow keys still reach the preview. */}
            <button
              type="button"
              title="缩小"
              aria-disabled={scale <= fit}
              onClick={() => scale > fit && setZoom(smaller)}
            >
              <ZoomOut />
            </button>
            <button type="button" className="preview-scale" title="原始大小 (100%)" onClick={() => setZoom(1)}>
              {Math.round(scale * 100)}%
            </button>
            <button type="button" title="放大" aria-disabled={!larger} onClick={() => larger && setZoom(larger)}>
              <ZoomIn />
            </button>
            <button type="button" title="适应窗口" onClick={() => setZoom(undefined)}>
              <Scan />
            </button>
          </div>
        )}
        <a href={data} download={name}><Download />下载</a>
        <button type="button" aria-label="关闭预览" title="关闭预览 (Esc)" onClick={() => dialog.current!.close()}>
          <X />
        </button>
      </div>
      <div className="preview-viewport" ref={viewport} tabIndex={0}>
        <img
          ref={image}
          key={index}
          src={data}
          alt={name}
          hidden={failed}
          className={zoom ? undefined : 'fit'}
          style={zoom ? { width: width * scale } : undefined}
          onLoad={measure}
          onError={() => setFailed(true)}
        />
        {failed && <p role="alert">图片无法显示，请下载后查看</p>}
      </div>
    </dialog>
  )
}
