import { useState, type Dispatch, type SetStateAction } from 'react'
import type { Artifact, PageProps } from './types'

const size = (n: number) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')

export function AttachmentsGallery({ items, title = '交付物与预览' }: { items: Artifact[]; title?: string }) {
  if (!items.length) return null
  return (
    <section className="attachments" aria-label={title}>
      <h3>{title} · {items.length}</h3>
      <div className="attachment-grid">
        {items.map((a) => (
          <figure className="attachment-card" key={a.id}>
            {a.mime.startsWith('image/') ? (
              <a href={'/api/artifact/' + a.id} target="_blank" rel="noopener noreferrer">
                <img src={'/api/artifact/' + a.id} alt={a.filename} loading="lazy" />
              </a>
            ) : (
              <a className="file-chip" href={'/api/artifact/' + a.id} target="_blank" rel="noopener noreferrer">
                {a.filename}
              </a>
            )}
            <figcaption>
              <b>{a.filename}</b>
              <small>
                {size(a.size)} · {a.visibility === 'public' ? '公开预览' : '受保护材料'} · SHA-256 {a.sha256.slice(0, 12)}…
              </small>
              {a.details?.files?.length ? (
                <details>
                  <summary>压缩包内 {a.details.entries} 个文件（仅列目录，未执行）</summary>
                  <ul>
                    {a.details.files.slice(0, 20).map((f) => (
                      <li key={f.name}>{f.name} · {size(f.size)}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}

export function Attachments({
  state,
  refresh,
  scope,
  selected,
  setSelected,
}: Pick<PageProps, 'state' | 'refresh'> & {
  scope: 'idea' | 'submission'
  selected: number[]
  setSelected: Dispatch<SetStateAction<number[]>>
}) {
  const [visibility, setVisibility] = useState<'protected' | 'public'>('protected')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const me = state.me
  const pending = state.artifacts.filter(
    (a) => a.ownerId === me?.id && a.scope === scope && a.ideaId === null && a.submissionId === null,
  )
  async function upload(files: FileList | null) {
    if (!files?.length || busy) return
    setBusy(true)
    setError('')
    const ids: number[] = []
    try {
      for (const file of Array.from(files)) {
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: {
            'X-Relay': '1',
            'X-File-Name': encodeURIComponent(file.name),
            'X-Scope': scope,
            'X-Visibility': visibility,
            'Content-Type': 'application/octet-stream',
          },
          body: file,
        })
        const data = await res.json()
        if (!res.ok) throw Error(data.error || '上传失败')
        ids.push(data.id)
      }
      setSelected((old) => [...new Set([...old, ...ids])])
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="attachments uploader" aria-label="上传附件">
      <h3>交付物附件</h3>
      <p className="muted">
        支持 PNG / JPG / WebP、PDF、TXT / MD、源码 ZIP（单个不超过 20 MB）。文件只保存不执行；压缩包只读取目录，不解压。请勿上传密钥、隐私或无权公开的材料。
      </p>
      <div className="upload-row">
        <label className="wf-field">
          <span>新附件可见范围</span>
          <select aria-label="附件可见范围" value={visibility} onChange={(e) => setVisibility(e.target.value as 'protected' | 'public')}>
            <option value="protected">受保护（仅发起人、获授权认领者、核验者与运营可见）</option>
            <option value="public">{scope === 'idea' ? '公开预览（所有人可见）' : '核验通过后可公开展示'}</option>
          </select>
        </label>
        <label className="btn outline upload-button">
          {busy ? '上传中…' : '选择文件上传'}
          <input
            aria-label="上传附件"
            type="file"
            multiple
            disabled={busy}
            accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md,.zip"
            onChange={(e) => {
              void upload(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {error && <p className="wf-error" role="alert">{error}</p>}
      {pending.length > 0 && (
        <div className="pending-files">
          <small>已上传、等待随本次发布/提交绑定的附件（勾选要包含的）：</small>
          {pending.map((a) => (
            <label key={a.id} className="pending-file">
              <input
                type="checkbox"
                aria-label={`选择附件 ${a.filename}`}
                checked={selected.includes(a.id)}
                onChange={(e) =>
                  setSelected((old) => (e.target.checked ? [...new Set([...old, a.id])] : old.filter((x) => x !== a.id)))
                }
              />
              <span>
                {a.filename} · {size(a.size)} · {a.visibility === 'public' ? '公开预览' : '受保护'} · {a.sha256.slice(0, 10)}…
              </span>
            </label>
          ))}
        </div>
      )}
    </section>
  )
}
