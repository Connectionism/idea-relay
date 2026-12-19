import { useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  CircleCheck,
  Eye,
  Flag,
  GitBranch,
  History,
  Pencil,
  Plus,
  Send,
  X,
} from 'lucide-react'
import {
  categories,
  statuses,
  type Claim,
  type Idea,
  type PageProps,
  type Seed,
  type State,
  type Submission,
  type Work,
} from './types'
import './workflow.css'
import { LinkButton } from './LinkButton'
import { Lineage } from './Lineage'
import { Attachments, AttachmentsGallery } from './Attachments'
import {
  buildPayload,
  editorBackupKey,
  formatSaveTime,
  makeBackup,
  parseBackup,
  publishReadiness,
  serializePayload,
  validateSave,
  type BackupMode,
  type BackupSnapshot,
  type RequiredKey,
} from './editorModel'
import {
  emptyCriterion,
  LICENSE_LABELS,
  LICENSE_OPTIONS,
  OUTCOME_LABELS,
  OUTCOME_STATUSES,
  type AcceptanceCriterion,
  type AcceptanceOutcome,
} from './contract'

const date = (value: string) =>
  new Date(value).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const reason = (error: unknown) => (error instanceof Error ? error.message : '操作失败，请稍后再试')
const ORIGIN_LABELS: Record<string, string> = {
  original: '原创',
  derived: '基于上游项目改编',
  rewrite: '重写',
}
const PROVENANCE_KEYS = new Set(['origin', 'sourceRepo', 'sourceCommit', 'aiDisclosure'])

function External({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href || !/^https?:\/\//i.test(href) || /[\s\\]/.test(href)) return <>{children}</>
  try {
    const parsed = new URL(href)
    if (parsed.username || parsed.password) return <>{children}</>
  } catch {
    return <>{children}</>
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" title={href}>
      {children || href}
      <ArrowUpRight size={14} />
    </a>
  )
}

function Text({ children }: { children: string }) {
  return (
    <div className="wf-text">
      <Markdown
        skipHtml
        components={{ a: External, img: ({ alt }) => <span>{alt || '外部图片已隐藏'}</span> }}
      >
        {children}
      </Markdown>
    </div>
  )
}

function Person({ state, id }: { state: State; id: number }) {
  const user = state.users.find((u) => u.id === id)
  return user ? <a href={'#/user/' + id}>{user.name}</a> : <>用户 #{id}</>
}

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      className="wf wf-dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="wf-row wf-dialog-head">
        <h2>{title}</h2>
        <button type="button" className="wf-link" aria-label="关闭" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

function Field({
  label,
  value,
  set,
  placeholder,
  rows,
  max = 2000,
  required = false,
  url = false,
  invalid = false,
  hint,
  ariaLabel,
}: {
  label: string
  value: string
  set: (value: string) => void
  placeholder?: string
  rows?: number
  max?: number
  required?: boolean
  url?: boolean
  invalid?: boolean
  hint?: string
  ariaLabel?: string
}) {
  const shared = {
    value,
    placeholder,
    required,
    maxLength: max,
    'aria-label': ariaLabel ?? label,
    'aria-invalid': invalid || undefined,
    onChange: (e: { target: { value: string } }) => set(e.target.value),
  }
  return (
    <label className={'wf-field' + (invalid ? ' wf-field-invalid' : '')}>
      <span>
        {label}
        {required && <i aria-hidden="true"> *</i>}
      </span>
      {rows ? <textarea {...shared} rows={rows} /> : <input {...shared} type={url ? 'url' : 'text'} />}
      {invalid && hint && <small className="wf-field-hint">{hint}</small>}
    </label>
  )
}

function CriteriaView({ criteria }: { criteria: Seed['criteria'] }) {
  if (!Array.isArray(criteria)) return <Text>{criteria || '待补充'}</Text>
  if (!criteria.length) return <p className="muted">尚未填写验收条件</p>
  return (
    <ol className="wf-criteria-list">
      {criteria.map((c, i) => (
        <li key={i}>
          <b>条件 {i + 1}</b>
          <dl>
            <dt>输入</dt>
            <dd>
              <Text>{c.input || '待补充'}</Text>
            </dd>
            <dt>预期输出</dt>
            <dd>
              <Text>{c.expected || '待补充'}</Text>
            </dd>
            <dt>判定方法</dt>
            <dd>
              <Text>{c.method || '待补充'}</Text>
            </dd>
            <dt>容忍范围</dt>
            <dd>
              <Text>{c.tolerance || '待补充'}</Text>
            </dd>
            <dt>所需证据</dt>
            <dd>
              <Text>{c.requiredEvidence || '待补充'}</Text>
            </dd>
          </dl>
        </li>
      ))}
    </ol>
  )
}

function OutcomesView({ outcomes }: { outcomes: AcceptanceOutcome[] }) {
  return (
    <ol className="wf-criteria-list">
      {outcomes.map((o, i) => (
        <li key={i}>
          <b>
            第 {i + 1} 项自测 · {OUTCOME_LABELS[o.status]}
          </b>
          <dl>
            <dt>实际结果</dt>
            <dd>
              <Text>{o.actual || '待补充'}</Text>
            </dd>
            <dt>本项证据</dt>
            <dd>
              <Text>{o.evidence || '未测，暂无证据'}</Text>
            </dd>
          </dl>
        </li>
      ))}
    </ol>
  )
}

function Content({ idea }: { idea: Seed }) {
  return (
    <div className="wf-stack wf-reading">
      <section>
        <h2>创意描述</h2>
        <Text>{idea.description || '暂无描述'}</Text>
      </section>
      {(
        [
          ['当前进度', idea.progress],
          ['需要帮助', idea.helpNeeded],
          ['需要解决的问题', idea.problem],
          ['目标用户', idea.audience],
          ['预期效果', idea.outcome],
        ] as const
      ).map(
        ([label, value]) =>
          value && (
            <section key={label}>
              <h3>{label}</h3>
              <Text>{value}</Text>
            </section>
          ),
      )}
      <section className="wf-criteria">
        <h3>
          <CircleCheck size={18} />
          验收标准
        </h3>
        <CriteriaView criteria={idea.criteria} />
      </section>
      <dl>
        {idea.references && (
          <>
            <dt>参考资料</dt>
            <dd>
              <Text>{idea.references}</Text>
            </dd>
          </>
        )}
        {idea.link && (
          <>
            <dt>相关链接</dt>
            <dd>
              <External href={idea.link} />
            </dd>
          </>
        )}
        {idea.source && (
          <>
            <dt>补充来源说明</dt>
            <dd>{idea.source}</dd>
          </>
        )}
        <dt>使用许可</dt>
        <dd>{idea.license || '待补充'}</dd>
        <dt>来源类型</dt>
        <dd>{ORIGIN_LABELS[idea.origin || ''] || '待补充'}</dd>
        {idea.sourceRepo && (
          <>
            <dt>上游仓库或来源链接</dt>
            <dd>
              <External href={idea.sourceRepo} />
            </dd>
          </>
        )}
        {idea.sourceCommit && (
          <>
            <dt>上游提交号或版本</dt>
            <dd>{idea.sourceCommit}</dd>
          </>
        )}
        {idea.dependencies && (
          <>
            <dt>第三方依赖与素材</dt>
            <dd>
              <Text>{idea.dependencies}</Text>
            </dd>
          </>
        )}
        <dt>AI 辅助说明</dt>
        <dd>
          <Text>{idea.aiDisclosure || '待补充'}</Text>
        </dd>
      </dl>
    </div>
  )
}

function Heading({ idea }: { idea: Seed }) {
  return (
    <>
      <div className="wf-meta">
        <b>{idea.category || '未分类'}</b>
        {idea.tags.map((tag) => (
          <span key={tag}>#{tag}</span>
        ))}
      </div>
      <h1>{idea.title || '未命名创意'}</h1>
      <p className="wf-lead">{idea.summary}</p>
    </>
  )
}

const blank: Seed = {
  kind: 'idea',
  title: '',
  summary: '',
  description: '',
  problem: '',
  audience: '',
  outcome: '',
  criteria: [],
  category: '',
  tags: [],
  references: '',
  source: '',
  license: '',
  link: '',
  parentId: null,
  parentSubmissionId: null,
}

// Legacy free text is kept readable; when editing, offer it as the first expected output.
function criteriaRows(criteria: Seed['criteria']): AcceptanceCriterion[] {
  if (Array.isArray(criteria)) {
    return criteria.length ? criteria.map((c) => ({ ...emptyCriterion(), ...c })) : [emptyCriterion()]
  }
  const text = (criteria || '').trim()
  return text ? [{ ...emptyCriterion(), expected: text }] : [emptyCriterion()]
}
const criteriaListOf = (criteria: Seed['criteria']): AcceptanceCriterion[] =>
  Array.isArray(criteria) ? criteria : []

type EditorProps = PageProps & { idea?: Idea; parent?: Idea; parentSubmissionId?: number; template?: Seed }
export function Editor({ idea, parent, parentSubmissionId, template, state, act, toast, refresh }: EditorProps) {
  const original = parent ?? state.ideas.find((i) => i.id === idea?.parentId)
  const work = state.submissions.find((s) => s.id === (parentSubmissionId ?? idea?.parentSubmissionId))
  const initial = idea ??
    template ?? {
      ...blank,
      category: parent?.category ?? '',
      parentId: parent?.id ?? null,
      parentSubmissionId: parentSubmissionId ?? null,
      source: original ? [original.title, work?.title].filter(Boolean).join(' / ') : '',
    }
  const [data, setData] = useState<Seed>(() => {
    const {
      kind = 'idea',
      progress = '',
      helpNeeded = '',
      title,
      summary,
      description,
      problem,
      audience,
      outcome,
      category,
      tags,
      references,
      source,
      license,
      link,
      parentId,
      parentSubmissionId,
      origin = '',
      sourceRepo = '',
      sourceCommit = '',
      dependencies = '',
      aiDisclosure = '',
    } = initial
    return {
      kind,
      progress,
      helpNeeded,
      title,
      summary,
      description,
      problem,
      audience,
      outcome,
      criteria: [],
      category,
      tags,
      references,
      source,
      license,
      link,
      parentId,
      parentSubmissionId,
      origin,
      sourceRepo,
      sourceCommit,
      dependencies,
      aiDisclosure,
    }
  })
  const [criteriaList, setCriteriaList] = useState<AcceptanceCriterion[]>(() => criteriaRows(initial.criteria))
  const legacyCriteria = typeof initial.criteria === 'string' && initial.criteria.trim() !== ''
  const [tagLine, setTags] = useState(initial.tags.join('、'))
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempted, setAttempted] = useState<'draft' | 'publish' | null>(null)
  const [saved, setSaved] = useState<Idea | undefined>(idea)
  const [artifactIds, setArtifactIds] = useState<number[]>([])
  const [agentAssisted, setAgentAssisted] = useState(Boolean(initial.agentAssisted))
  const [lastSave, setLastSave] = useState<{ at: number; mode: 'auto' | 'manual' } | null>(null)
  const [autoError, setAutoError] = useState<{ snapshot: string; message: string } | null>(null)
  const [restore, setRestore] = useState<BackupSnapshot | null>(null)
  const [restoreChecked, setRestoreChecked] = useState(false)
  const [provenanceOpen, setProvenanceOpen] = useState(true)
  const [backupState, setBackupState] = useState<'idle' | 'ok' | 'failed'>('idle')
  const published = !!saved && !saved.draft
  const autosave = !!saved && saved.draft
  const backupEnabled = !autosave
  const action = published ? '发布更新' : '发布创意'
  const strictPublish = !!state.antiAbuse

  // 发布准备、错误文案和保存前校验全部来自 editorModel 的同一套计算。
  const payload = buildPayload(data, criteriaList, tagLine, { artifactIds, agentAssisted })
  const snapshot = serializePayload(payload)
  const readiness = publishReadiness(data, criteriaList, { strict: strictPublish })
  const live = useRef({ data, criteriaList, tagLine, payload, snapshot })
  live.current = { data, criteriaList, tagLine, payload, snapshot }
  const baselineRef = useRef(snapshot)
  const savedRef = useRef<Idea | undefined>(idea)
  const busyRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const dirty = snapshot !== baselineRef.current
  useEffect(() => {
    setError('')
  }, [snapshot])

  const backupMode: BackupMode = idea ? 'edit' : template ? 'template' : parent ? 'fork' : 'new'
  const backupKey = editorBackupKey({
    userId: state.me?.id ?? null,
    mode: backupMode,
    ideaId: idea?.id ?? null,
    template: template ?? null,
    parentId: parent?.id ?? null,
    parentSubmissionId: parentSubmissionId ?? null,
  })

  function removeBackup() {
    try {
      window.localStorage.removeItem(backupKey)
    } catch {
      // localStorage 不可用时只影响本机备份，不影响手动保存。
    }
  }

  // 非自动保存的编辑（新表单、模板、衍生、已发布创意的修改）读取本机备份：
  // 只有与挂载时基线不同才提示恢复，避免把已保存内容当成未保存修改。
  useEffect(() => {
    if (!backupEnabled) {
      setRestoreChecked(true)
      return
    }
    let found: BackupSnapshot | null = null
    try {
      found = parseBackup(window.localStorage.getItem(backupKey))
    } catch {
      found = null
    }
    if (found) {
      const restored = serializePayload(
        buildPayload(found.state.data, found.state.criteria, found.state.tagLine, {
          artifactIds: found.state.artifactIds,
          agentAssisted: found.state.agentAssisted,
        }),
      )
      if (restored === baselineRef.current) {
        removeBackup()
        found = null
      }
    }
    setRestore(found)
    setRestoreChecked(true)
    // backupKey/backupEnabled 在单个编辑器实例内固定；基线只在挂载时读取。
  }, [backupKey, backupEnabled])

  // 有实际改动才写本机备份；恢复提示未处理前不改动旧备份，避免覆盖可恢复的数据。
  useEffect(() => {
    if (!backupEnabled || !restoreChecked || restore) return
    const current = live.current
    try {
      if (current.snapshot !== baselineRef.current) {
        window.localStorage.setItem(
          backupKey,
          makeBackup(
            {
              data: current.data,
              criteria: current.criteriaList,
              tagLine: current.tagLine,
              artifactIds: current.payload.artifactIds,
              agentAssisted: current.payload.agentAssisted,
            },
            Date.now(),
          ),
        )
        setBackupState('ok')
      } else {
        window.localStorage.removeItem(backupKey)
        setBackupState('idle')
      }
    } catch {
      setBackupState('failed')
    }
  }, [backupEnabled, restoreChecked, restore, backupKey, snapshot, dirty])

  // 离开页面（刷新、关闭、外链）时浏览器原生确认；发布成功或保存后基线同步更新，不会误拦。
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (live.current.snapshot === baselineRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [])

  // 站内会改变 hash 的链接：捕获阶段提前确认，取消就阻止跳转。地址栏手改与前进后退无法由页面拦截。
  useEffect(() => {
    function guardLink(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const node = event.target
      if (!(node instanceof Element)) return
      const anchor = node.closest('a[href^="#/"]')
      if (!anchor || anchor.getAttribute('target') === '_blank') return
      let destination = ''
      try {
        destination = new URL((anchor as HTMLAnchorElement).href, location.href).hash
      } catch {
        return
      }
      if (destination === location.hash) return
      if (live.current.snapshot === baselineRef.current) return
      if (!window.confirm('有尚未保存的修改，确定离开吗？')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    document.addEventListener('click', guardLink, true)
    return () => document.removeEventListener('click', guardLink, true)
  }, [])

  // 已存在的草稿：内容变化后防抖约 1.2 秒自动保存。自动保存失败后，同一快照不自动重试，
  // 用户继续修改或手动保存时再试，避免网络异常时定时器空转。
  useEffect(() => {
    if (!autosave || !dirty || busy) return
    if (autoError && autoError.snapshot === snapshot) return
    const timer = window.setTimeout(() => {
      timerRef.current = null
      void save(true, 'auto')
    }, 1200)
    timerRef.current = timer
    return () => {
      window.clearTimeout(timer)
      if (timerRef.current === timer) timerRef.current = null
    }
    // save 通过 live/busyRef 读取最新内容，这里只需跟随快照、脏状态和保存状态。
  }, [snapshot, dirty, autosave, busy, autoError])

  const bind = (key: Exclude<keyof Seed, 'tags' | 'criteria' | 'kind' | 'parentId' | 'parentSubmissionId' | 'agentAssisted'>) => ({
    value: (data[key] as string) ?? '',
    set: (value: string) => setData((old) => ({ ...old, [key]: value })),
    required: ['title', 'summary', 'description', 'category', 'license'].includes(key),
  })
  const setCriterion = (index: number, key: keyof AcceptanceCriterion, value: string) =>
    setCriteriaList((old) => old.map((c, i) => (i === index ? { ...c, [key]: value } : c)))

  // 发布校验失败时，展开来源声明区并把第一个缺项滚动到视野内，避免用户找不到要补的字段。
  function revealField(key?: string) {
    if (key && PROVENANCE_KEYS.has(key)) setProvenanceOpen(true)
    setPreview(false)
    window.setTimeout(() => {
      const root = document.querySelector('.wf-editor')
      if (!root) return
      let target: HTMLElement | null = null
      if (key === 'criteria' || key?.startsWith('criterion.')) {
        target = root.querySelector<HTMLElement>('.wf-criteria')
      } else if (key) {
        const labels: Record<string, string[]> = {
          title: ['创意标题'],
          summary: ['一句话介绍'],
          description: ['创意描述'],
          category: ['分类'],
          license: ['使用许可'],
          origin: ['来源类型'],
          sourceRepo: ['上游仓库或来源链接'],
          sourceCommit: ['上游提交号或版本'],
          aiDisclosure: ['AI 辅助说明'],
          progress: ['当前进度'],
          helpNeeded: ['需要帮助'],
          link: ['半成品材料链接 *', '相关链接'],
        }
        for (const label of labels[key] ?? []) {
          target = root.querySelector<HTMLElement>(`[aria-label="${label}"]`)
          if (target) break
        }
      }
      if (!target) target = root.querySelector<HTMLElement>('[aria-invalid="true"]')
      if (!target) return
      target.scrollIntoView({ block: 'center' })
      if (typeof target.focus === 'function') target.focus({ preventScroll: true })
    }, 0)
  }

  async function save(draft: boolean, origin: 'manual' | 'auto' = 'manual') {
    if (busyRef.current) return
    const current = live.current
    const validation = validateSave(draft ? 'draft' : 'publish', current.data, current.criteriaList, {
      strict: strictPublish,
    })
    if (!validation.ok) {
      if (origin === 'auto') {
        setAutoError({ snapshot: current.snapshot, message: validation.message })
        return
      }
      setAttempted(draft ? 'draft' : 'publish')
      setError(validation.message)
      revealField(validation.invalid[0])
      return
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    busyRef.current = true
    setBusy(true)
    setError('')
    if (!draft) setAttempted(null)
    const sentSnapshot = current.snapshot
    const currentSaved = savedRef.current
    try {
      const result = await act('idea', {
        ...current.payload,
        id: currentSaved?.id,
        version: currentSaved?.version,
        draft,
      })
      const id = result.id ?? currentSaved?.id
      if (!id) throw new Error('无法定位保存的创意，请在个人主页检查。')
      // 基线只推进到这次真正发出去的快照；期间新输入仍相对新基线为 dirty，会继续保存最新 payload。
      const stillSame = live.current.snapshot === sentSnapshot
      baselineRef.current = sentSnapshot
      setAutoError(null)
      setAttempted(null)
      if (draft) {
        if (!currentSaved) {
          if (stillSame) {
            removeBackup()
            setRestore(null)
          }
          toast('草稿已保存，仅自己可见')
          setPreview(false)
          location.hash = '#/edit/' + id
          return
        }
        const next: Idea = { ...currentSaved, ...current.payload, id, version: currentSaved.version + 1 }
        savedRef.current = next
        setSaved(next)
        setLastSave({ at: Date.now(), mode: origin === 'auto' ? 'auto' : 'manual' })
        if (origin === 'manual') {
          toast('草稿已保存，仅自己可见')
          setPreview(false)
        }
        return
      }
      if (stillSame) {
        removeBackup()
        setRestore(null)
      } else {
        // 发布成功但保存期间又有新输入：不把新输入当成已发布内容，留作本机备份供回来恢复。
        try {
          window.localStorage.setItem(
            editorBackupKey({ userId: state.me?.id ?? null, mode: 'edit', ideaId: id }),
            makeBackup(
              {
                data: live.current.data,
                criteria: live.current.criteriaList,
                tagLine: live.current.tagLine,
                artifactIds: live.current.payload.artifactIds,
                agentAssisted: live.current.payload.agentAssisted,
              },
              Date.now(),
            ),
          )
        } catch {
          // 备份失败不阻断发布后的正常跳转。
        }
      }
      toast(currentSaved && !currentSaved.draft ? '已发布新版本' : '创意已发布')
      setPreview(false)
      location.hash = '#/idea/' + id
    } catch (e) {
      const message = reason(e)
      if (origin === 'auto') setAutoError({ snapshot: sentSnapshot, message })
      else setError(message)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const showing = attempted ? validateSave(attempted, data, criteriaList, { strict: strictPublish }) : null
  const previewCheck = validateSave('publish', data, criteriaList, { strict: strictPublish })
  const invalidSet = new Set(showing ? showing.invalid : [])
  const fieldHint = (key: RequiredKey, fallback: string) => {
    const item = showing?.missing.find((entry) => entry.key === key)
    return item?.detail ? `${item.label}：${item.detail}` : fallback
  }
  const criteriaIssue =
    showing && attempted === 'publish' ? showing.missing.find((item) => item.key === 'criteria') : undefined
  const activeAutoError = autoError && autoError.snapshot === snapshot ? autoError.message : ''
  let saveStatus = ''
  let saveTone = 'idle'
  if (autosave) {
    if (busy) {
      saveStatus = '正在保存…'
      saveTone = 'saving'
    } else if (activeAutoError) {
      saveStatus = '自动保存失败：' + activeAutoError + '（继续修改或手动保存时会重试）'
      saveTone = 'error'
    } else if (dirty) {
      saveStatus = '未保存修改，稍后自动保存'
      saveTone = 'dirty'
    } else if (lastSave) {
      saveStatus = (lastSave.mode === 'auto' ? '已自动保存 ' : '已保存 ') + formatSaveTime(lastSave.at)
      saveTone = 'saved'
    } else {
      saveStatus = '所有修改已保存'
      saveTone = 'saved'
    }
  } else if (dirty) {
    saveStatus =
      backupState === 'ok'
        ? '未保存修改 · 已在本机备份，刷新后可恢复'
        : backupState === 'failed'
          ? '未保存修改 · 本机备份不可用，请先手动保存或发布'
          : '未保存修改'
    saveTone = backupState === 'failed' ? 'error' : 'dirty'
  } else if (lastSave?.mode === 'manual') {
    saveStatus = '已保存 ' + formatSaveTime(lastSave.at)
    saveTone = 'saved'
  }

  function applyRestore() {
    if (!restore) return
    setData(restore.state.data)
    setCriteriaList(restore.state.criteria)
    setTags(restore.state.tagLine)
    setArtifactIds(restore.state.artifactIds ?? [])
    setAgentAssisted(!!restore.state.agentAssisted)
    setRestore(null)
    setError('')
    setAttempted(null)
    setAutoError(null)
  }
  function dismissRestore() {
    if (!restore) return
    removeBackup()
    setRestore(null)
  }
  const feedback = error && (
    <p className="wf-error" role="alert">
      {error}
    </p>
  )
  return (
    <div className="wf wf-editor">
      <a className="wf-back" href={published ? '#/idea/' + saved.id : '#/ideas'}>
        <ArrowLeft size={16} />
        {published ? '创意详情' : '创意广场'}
      </a>
      <h1>{published ? '编辑创意' : original ? '衍生创意' : saved ? '编辑草稿' : '发布创意'}</h1>
      <p className="muted">
        {original
          ? '接力自「' + original.title + '」' + (work ? ' · ' + work.title : '')
          : '写下你希望解决的问题，让其他人知道如何接力。'}
      </p>
      {restore && (
        <div className="wf-restore">
          <p>
            发现一份本机备份（
            {new Date(restore.savedAt).toLocaleString('zh-CN', {
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
            ），来自上次未保存的编辑。
          </p>
          <div className="wf-buttons">
            <button type="button" className="btn outline" onClick={applyRestore}>
              恢复备份
            </button>
            <button type="button" className="wf-link" onClick={dismissRestore}>
              丢弃备份
            </button>
          </div>
        </div>
      )}
      {!template &&
        !original &&
        !saved &&
        !Object.values(data).some((value) => typeof value === 'string' && value) &&
        !tagLine && (
          <a className="browse-guide" href="#/start">
            <Pencil size={15} />
            试试分步引导，从一句话开始
          </a>
        )}
      <form
        className="wf-grid"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void save(false)
        }}
      >
        <div className="panel wf-stack">
          <Field
            label="创意标题"
            {...bind('title')}
            placeholder="给你的想法起一个清晰的名字"
            max={100}
            invalid={invalidSet.has('title')}
            hint={fieldHint('title', '请填写创意标题')}
          />
          <Field
            label="一句话介绍"
            {...bind('summary')}
            placeholder="为谁，解决了什么问题？"
            max={300}
            invalid={invalidSet.has('summary')}
            hint={fieldHint('summary', '请填写一句话介绍')}
          />
          <label className="wf-field">
            <span>发布类型</span>
            <select
              aria-label="发布类型"
              value={data.kind}
              onChange={(e) => setData((old) => ({ ...old, kind: e.target.value as Seed['kind'] }))}
            >
              <option value="idea">创意 / 真实需求</option>
              <option value="help">半成品求助</option>
            </select>
          </label>
          <Field
            label="当前进度"
            {...bind('progress')}
            required={data.kind === 'help'}
            max={100}
            placeholder="例如已有网页原型，能导入书签"
            invalid={invalidSet.has('progress')}
            hint="请填写当前进度"
          />
          <Field
            label="需要帮助"
            {...bind('helpNeeded')}
            required={data.kind === 'help'}
            max={160}
            placeholder="例如改进自动分类逻辑"
            invalid={invalidSet.has('helpNeeded')}
            hint="请填写需要帮助"
          />
          {data.kind === 'help' && (
            <Field
              label="半成品材料链接 *"
              {...bind('link')}
              placeholder="可公开访问的原型、演示或仓库，https://"
              url
              invalid={invalidSet.has('link')}
              hint="请填写半成品材料链接"
            />
          )}
          <Field
            label="创意描述"
            {...bind('description')}
            placeholder="展开说说这个想法、使用场景和实现思路。支持 Markdown。"
            rows={7}
            max={10000}
            invalid={invalidSet.has('description')}
            hint={fieldHint('description', '请填写创意描述')}
          />
          <section className={'wf-criteria' + (criteriaIssue ? ' wf-criteria-invalid' : '')}>
            <h3>
              <CircleCheck size={18} />
              验收标准（每项写清如何验证）
            </h3>
            {criteriaIssue && <p className="wf-field-hint">验收条件：{criteriaIssue.detail}</p>}
            {!criteriaList.length && (
              <p className="muted">还没有验收条件。发布前至少添加 1 项并写全五项。</p>
            )}
            {legacyCriteria && (
              <p className="muted">历史自由文本已预填到预期输出，请补齐输入、判定方法、容忍范围和所需证据后再发布。</p>
            )}
            {criteriaList.map((c, i) => (
              <fieldset className="wf-criterion" key={i}>
                <legend>验收条件 {i + 1}</legend>
                <button
                  type="button"
                  className="wf-criterion-remove"
                  onClick={() => setCriteriaList((old) => old.filter((_, index) => index !== i))}
                >
                  删除条件 {i + 1}
                </button>
                <Field
                  label={`验收条件${i + 1}输入`}
                  value={c.input}
                  set={(v) => setCriterion(i, 'input', v)}
                  rows={2}
                  placeholder="使用什么输入或操作步骤"
                  invalid={invalidSet.has(`criterion.${i}.input`)}
                  hint="请填写输入"
                />
                <Field
                  label={`验收条件${i + 1}预期输出`}
                  value={c.expected}
                  set={(v) => setCriterion(i, 'expected', v)}
                  rows={2}
                  placeholder="应当看到什么可检查的结果"
                  invalid={invalidSet.has(`criterion.${i}.expected`)}
                  hint="请填写预期输出"
                />
                <Field
                  label={`验收条件${i + 1}判定方法`}
                  value={c.method}
                  set={(v) => setCriterion(i, 'method', v)}
                  rows={2}
                  placeholder="怎样判定是否达标"
                  invalid={invalidSet.has(`criterion.${i}.method`)}
                  hint="请填写判定方法"
                />
                <Field
                  label={`验收条件${i + 1}容忍范围`}
                  value={c.tolerance}
                  set={(v) => setCriterion(i, 'tolerance', v)}
                  rows={2}
                  placeholder="允许的误差；不接受误差请写不允许"
                  invalid={invalidSet.has(`criterion.${i}.tolerance`)}
                  hint="请填写容忍范围"
                />
                <Field
                  label={`验收条件${i + 1}所需证据`}
                  value={c.requiredEvidence}
                  set={(v) => setCriterion(i, 'requiredEvidence', v)}
                  rows={2}
                  placeholder="需要提交哪些截图、日志、样例或链接"
                  invalid={invalidSet.has(`criterion.${i}.requiredEvidence`)}
                  hint="请填写所需证据"
                />
              </fieldset>
            ))}
            {criteriaList.length < 20 && (
              <button
                type="button"
                className="btn outline"
                onClick={() => setCriteriaList((old) => [...old, emptyCriterion()])}
              >
                添加验收条件
              </button>
            )}
          </section>
          <details
            open={provenanceOpen}
            className="wf-provenance"
            onToggle={(e) => setProvenanceOpen(e.currentTarget.open)}
          >
            <summary>来源、依赖与 AI 声明（发布必填）</summary>
            <div className="wf-stack">
              <label className={'wf-field' + (invalidSet.has('origin') ? ' wf-field-invalid' : '')}>
                <span>来源类型<i aria-hidden="true"> *</i></span>
                <select
                  aria-label="来源类型"
                  aria-invalid={invalidSet.has('origin') || undefined}
                  value={data.origin || ''}
                  onChange={(e) => setData((old) => ({ ...old, origin: e.target.value }))}
                >
                  <option value="">请选择来源类型：原创、改编或重写</option>
                  <option value="original">原创</option>
                  <option value="derived">基于上游项目改编</option>
                  <option value="rewrite">重写</option>
                </select>
                {invalidSet.has('origin') && (
                  <small className="wf-field-hint">请选择来源类型：原创、改编或重写</small>
                )}
              </label>
              <Field
                label="上游仓库或来源链接"
                {...bind('sourceRepo')}
                placeholder="原创可留空；改编/重写必填"
                url
                invalid={invalidSet.has('sourceRepo')}
                hint="改编或重写须填写上游仓库或来源链接"
              />
              <Field
                label="上游提交号或版本"
                {...bind('sourceCommit')}
                placeholder="例如 commit SHA 或 tag"
                invalid={invalidSet.has('sourceCommit')}
                hint="改编或重写须填写对应的上游提交号或版本"
              />
              <Field label="第三方依赖与素材" {...bind('dependencies')} rows={2} placeholder="列出第三方代码、素材、数据及其许可；没有请写无" />
              <Field
                label="AI 辅助说明"
                {...bind('aiDisclosure')}
                rows={2}
                placeholder="说明 AI 参与了哪些部分；未使用也请写明"
                invalid={invalidSet.has('aiDisclosure')}
                hint={fieldHint('aiDisclosure', '请说明 AI 辅助范围，未使用 AI 也请写明')}
              />
            </div>
          </details>
          <Attachments state={state} refresh={refresh} scope="idea" selected={artifactIds} setSelected={setArtifactIds} />
          <AttachmentsGallery
            title="本创意已保存的附件"
            items={state.artifacts.filter((a) => a.submissionId === null && a.ideaId === (saved?.id ?? idea?.id))}
          />
          <label className="wf-check">
            <input type="checkbox" checked={agentAssisted} onChange={(e) => setAgentAssisted(e.target.checked)} /> 本次发布有智能体协助（如实标注，平台可审计）
          </label>
          <details>
            <summary>
              补充需求与来源 <small>选填</small>
            </summary>
            <div className="wf-stack">
              <Field label="需要解决的问题" {...bind('problem')} rows={3} />
              <Field label="目标用户" {...bind('audience')} />
              <Field label="预期效果" {...bind('outcome')} rows={3} />
              <Field label="参考资料" {...bind('references')} rows={2} />
              <Field label="来源说明" {...bind('source')} rows={2} />
              {data.kind !== 'help' && <Field label="相关链接" {...bind('link')} placeholder="https://" url />}
            </div>
          </details>
        </div>
        <aside className="panel wf-stack">
          <label className="wf-field">
            <span>
              分类<i aria-hidden="true"> *</i>
            </span>
            <select
              required
              aria-label="分类"
              value={data.category}
              aria-invalid={invalidSet.has('category') || undefined}
              onChange={(e) => bind('category').set(e.target.value)}
            >
              <option value="">选择一个分类</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            {invalidSet.has('category') && <small className="wf-field-hint">请选择分类</small>}
          </label>
          <Field
            label="标签"
            value={tagLine}
            set={setTags}
            placeholder="逗号或空格分隔，最多 10 个"
            max={320}
          />
          <div>
            <label className="wf-field">
              <span>
                使用许可<i aria-hidden="true"> *</i>
              </span>
              <select
                aria-label="使用许可"
                value={data.license}
                aria-invalid={invalidSet.has('license') || undefined}
                onChange={(e) => setData((old) => ({ ...old, license: e.target.value }))}
              >
                <option value="">请选择使用许可</option>
                {LICENSE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {LICENSE_LABELS[code]}
                  </option>
                ))}
              </select>
            </label>
            {invalidSet.has('license') && <small className="wf-field-hint">请选择使用许可</small>}
            <small>公开创意不会自动转让权利。请确认你有权发布这些内容。</small>
          </div>
          <div className="wf-dock">
            <div className="wf-progress">
              <span>发布准备</span>
              <span>
                {readiness.done} / {readiness.total}
              </span>
              <progress aria-label="已填写的必填项" max={readiness.total} value={readiness.done} />
              {readiness.missing.length > 0 ? (
                <small>
                  还需填写：
                  {readiness.missing
                    .map((item) => (item.detail ? `${item.label}（${item.detail}）` : item.label))
                    .join('、')}
                </small>
              ) : (
                <small>必填项已齐，可以发布</small>
              )}
            </div>
            {saveStatus && (
              <p className={'wf-save-status wf-save-' + saveTone} role="status" aria-live="polite" data-state={saveTone}>
                {saveStatus}
              </p>
            )}
            {feedback}
            <div className="wf-buttons">
              {!published && (
                <button className="btn outline" type="button" disabled={busy} onClick={() => void save(true)}>
                  保存草稿
                </button>
              )}
              <button className="btn outline" type="button" onClick={() => setPreview(true)}>
                <Eye size={16} />
                预览
              </button>
              <button className="btn primary wf-wide" disabled={busy}>
                <Send size={16} />
                {action}
              </button>
            </div>
          </div>
        </aside>
      </form>
      {preview && (
        <Dialog title="发布预览" close={() => setPreview(false)}>
          <Heading idea={payload} />
          {!previewCheck.ok && (
            <section className="wf-preview-fix" aria-label="发布前还需补齐">
              <h3>发布前还需补齐 {previewCheck.missing.length} 项</h3>
              <ul>
                {previewCheck.missing.map((item) =>
                  item.key === 'origin' ? (
                    <li className="wf-preview-fix-control" key={item.key}>
                      <label className="wf-field">
                        <span>
                          来源类型<i aria-hidden="true"> *</i>
                        </span>
                        <select
                          aria-label="在发布预览中选择来源类型"
                          value={data.origin || ''}
                          onChange={(e) => setData((old) => ({ ...old, origin: e.target.value }))}
                        >
                          <option value="">请选择来源类型：原创、改编或重写</option>
                          <option value="original">原创</option>
                          <option value="derived">基于上游项目改编</option>
                          <option value="rewrite">重写</option>
                        </select>
                      </label>
                    </li>
                  ) : item.key === 'aiDisclosure' ? (
                    <li className="wf-preview-fix-control" key={item.key}>
                      <Field
                        label="AI 辅助说明"
                        ariaLabel="在发布预览中填写 AI 辅助说明"
                        value={data.aiDisclosure ?? ''}
                        set={(value) => setData((old) => ({ ...old, aiDisclosure: value }))}
                        rows={2}
                        max={1000}
                        placeholder="说明 AI 参与了哪些部分；未使用也请写明"
                        required
                        invalid
                        hint={item.detail || '请说明 AI 辅助范围，未使用 AI 也请写明'}
                      />
                    </li>
                  ) : item.key === 'sourceRepo' ? (
                    <li className="wf-preview-fix-control" key={item.key}>
                      <Field
                        label="上游仓库或来源链接"
                        ariaLabel="在发布预览中填写上游仓库或来源链接"
                        value={data.sourceRepo ?? ''}
                        set={(value) => setData((old) => ({ ...old, sourceRepo: value }))}
                        max={2000}
                        placeholder="https://"
                        required
                        url
                        invalid
                        hint="改编或重写须填写上游仓库或来源链接"
                      />
                    </li>
                  ) : item.key === 'sourceCommit' ? (
                    <li className="wf-preview-fix-control" key={item.key}>
                      <Field
                        label="上游提交号或版本"
                        ariaLabel="在发布预览中填写上游提交号或版本"
                        value={data.sourceCommit ?? ''}
                        set={(value) => setData((old) => ({ ...old, sourceCommit: value }))}
                        max={100}
                        placeholder="例如 commit SHA 或 tag"
                        required
                        invalid
                        hint="改编或重写须填写对应的上游提交号或版本"
                      />
                    </li>
                  ) : (
                    <li className="wf-preview-fix-row" key={item.key}>
                      <span>
                        {item.label}
                        {item.detail ? `（${item.detail}）` : ''}
                      </span>
                      <button
                        type="button"
                        className="wf-link"
                        onClick={() => {
                          setAttempted('publish')
                          revealField(item.key)
                        }}
                      >
                        去填写
                      </button>
                    </li>
                  ),
                )}
              </ul>
              {previewCheck.missing.some((item) =>
                ['origin', 'aiDisclosure', 'sourceRepo', 'sourceCommit'].includes(item.key),
              ) && (
                <p className="muted">带输入框的项可以直接在这里补齐；其他项点「去填写」回到表单修改。</p>
              )}
            </section>
          )}
          <Content idea={payload} />
          {previewCheck.ok && feedback}
          <div className="wf-buttons">
            <button className="btn outline" onClick={() => setPreview(false)}>
              继续编辑
            </button>
            <button className="btn primary" disabled={busy} onClick={() => save(false)}>
              {action}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function WorkFields({
  work,
  set,
  approved,
  criteria,
}: {
  work: Work
  set: (w: Work) => void
  approved: Submission[]
  criteria: Seed['criteria']
}) {
  const bind = (key: Exclude<keyof Work, 'parentId' | 'claimId' | 'outcomes' | 'agentAssisted'>) => ({
    value: (work[key] as string) ?? '',
    set: (value: string) => set({ ...work, [key]: value }),
  })
  const outcomes = work.outcomes ?? []
  const setOutcome = (index: number, key: keyof AcceptanceOutcome, value: string) => {
    const fallback: AcceptanceOutcome = { actual: '', evidence: '', status: 'untested' }
    const next = criteriaListOf(criteria).map((_, i) => ({ ...(outcomes[i] ?? fallback) }))
    next[index] = { ...next[index], [key]: value }
    set({ ...work, outcomes: next })
  }
  return (
    <>
      <div className="wf-pair">
        <Field required label="成果名称" {...bind('title')} max={100} />
        <Field required label="版本号" {...bind('version')} max={60} placeholder="如 1.0" />
      </div>
      <Field required label="实现说明" {...bind('description')} rows={3} />
      <Field required label="复现步骤" {...bind('usage')} rows={2} placeholder="其他人如何运行或使用它？" />
      {Array.isArray(criteria) ? (
        <div className="wf-stack">
          <h3>逐项自测 · 共 {criteria.length} 项</h3>
          {criteria.map((c, i) => {
            const outcome = outcomes[i] ?? { actual: '', evidence: '', status: 'untested' }
            return (
              <fieldset className="wf-criterion" key={i}>
                <legend>
                  第 {i + 1} 项 · {c.expected || '待补充'}
                </legend>
                <small>
                  判定：{c.method || '待补充'}　容忍：{c.tolerance || '待补充'}　所需证据：{c.requiredEvidence || '待补充'}
                </small>
                <label className="wf-field">
                  <span>第{i + 1}项自测结果</span>
                  <select
                    aria-label={`第${i + 1}项自测结果`}
                    value={outcome.status}
                    onChange={(e) => setOutcome(i, 'status', e.target.value)}
                  >
                    {OUTCOME_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {OUTCOME_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  required
                  label={`第${i + 1}项实际结果`}
                  value={outcome.actual}
                  set={(v) => setOutcome(i, 'actual', v)}
                  rows={2}
                  placeholder="实际执行后看到了什么"
                />
                <Field
                  required={outcome.status !== 'untested'}
                  label={`第${i + 1}项证据`}
                  value={outcome.evidence}
                  set={(v) => setOutcome(i, 'evidence', v)}
                  rows={2}
                  placeholder="本项的日志、样例、截图或链接"
                />
              </fieldset>
            )
          })}
        </div>
      ) : (
        <>
          <Field required label="完成情况" {...bind('checklist')} rows={2} placeholder="逐项对照上方验收标准" />
          <Field
            required
            label="验收证据"
            {...bind('evidence')}
            rows={3}
            placeholder="写下实测结果，可附截图或录像的 Markdown 链接"
          />
        </>
      )}
      <label className="wf-field">
        <span>
          使用许可<i aria-hidden="true"> *</i>
        </span>
        <select aria-label="使用许可" value={work.license} onChange={(e) => set({ ...work, license: e.target.value })}>
          <option value="">请选择使用许可</option>
          {LICENSE_OPTIONS.map((code) => (
            <option key={code} value={code}>
              {LICENSE_LABELS[code]}
            </option>
          ))}
        </select>
      </label>
      <Field label="演示链接" {...bind('demo')} url placeholder="https://" />
      <Field label="GitHub 仓库" {...bind('repo')} url placeholder="https://github.com/" />
      <Field label="已知问题" {...bind('issues')} rows={2} />
      <details open>
        <summary>交付来源、依赖与 AI 声明（提交必填）</summary>
        <div className="wf-stack">
          <label className="wf-field">
            <span>来源类型<i aria-hidden="true"> *</i></span>
            <select aria-label="来源类型" value={work.origin || ''} onChange={(e) => set({ ...work, origin: e.target.value })}>
              <option value="">请选择来源类型：原创、改编或重写</option>
              <option value="original">原创</option>
              <option value="derived">基于上游项目改编</option>
              <option value="rewrite">重写</option>
            </select>
          </label>
          <Field label="上游仓库或来源链接" {...bind('sourceRepo')} url placeholder="原创可留空；改编/重写必填" />
          <Field label="上游提交号或版本" {...bind('sourceCommit')} placeholder="commit SHA 或 tag" />
          <Field label="第三方依赖与素材" {...bind('dependencies')} rows={2} placeholder="第三方代码、素材、数据及其许可；没有写无" />
          <Field label="AI 辅助说明" {...bind('aiDisclosure')} rows={2} placeholder="AI 参与了哪些部分；未使用也请写明" />
        </div>
      </details>
      <label className="wf-check">
        <input type="checkbox" checked={Boolean(work.agentAssisted)} onChange={(e) => set({ ...work, agentAssisted: e.target.checked })} /> 本次交付有智能体协助（如实标注）
      </label>
      {approved.length > 0 && (
        <label className="wf-field">
          <span>重构自</span>
          <select
            value={work.parentId ?? ''}
            onChange={(e) => set({ ...work, parentId: Number(e.target.value) || null })}
          >
            <option value="">独立实现</option>
            {approved.map((s) => (
              <option value={s.id} key={s.id}>
                #{s.id} {s.title} · {s.version}
              </option>
            ))}
          </select>
        </label>
      )}
      <Field label="来源说明" {...bind('source')} rows={2} />
    </>
  )
}

const emptyWork: Work = {
  claimId: 0,
  title: '',
  version: '',
  description: '',
  evidence: '',
  checklist: '',
  outcomes: [],
  usage: '',
  license: '',
  demo: '',
  repo: '',
  issues: '',
  source: '',
  parentId: null,
  origin: '',
  sourceRepo: '',
  sourceCommit: '',
  dependencies: '',
  aiDisclosure: '',
  agentAssisted: false,
}

export function Detail({
  idea,
  act,
  state,
  login,
  toast,
  focusId,
  refresh,
}: PageProps & { idea: Idea; focusId?: number }) {
  useEffect(() => {
    if (focusId) document.getElementById('work-' + focusId)?.scrollIntoView({ block: 'start' })
  }, [focusId, state.submissions.length])
  const { me } = state
  const author = me?.id === idea.authorId
  const claims = state.claims.filter((c) => c.ideaId === idea.id && c.status !== 'cancelled')
  const mine = claims.find((c) => c.userId === me?.id)
  const works = state.submissions.filter((s) => s.ideaId === idea.id).sort((a, b) => b.id - a.id)
  const approved = works.filter((s) => s.status === 'approved')
  const fav = state.favorites.includes(idea.id)
  const versions = state.versions.filter((v) => v.id === idea.id).sort((a, b) => b.version - a.version)
  const origin = state.ideas.find((i) => i.id === idea.parentId)
  const entries = state.contributions.filter((e) => e.ideaId === idea.id).sort((a, b) => b.id - a.id)
  const [modal, setModal] = useState<'举报' | '提交成果' | '核验成果' | '取消认领' | '认领创意' | '更新进度' | null>(null)
  const [target, setTarget] = useState<Submission>()
  const [note, setNote] = useState('')
  const [work, setWork] = useState(emptyWork)
  const [submissionFiles, setSubmissionFiles] = useState<number[]>([])
  const [claimPlan, setClaimPlan] = useState('')
  const [claimEta, setClaimEta] = useState('3')
  const [claimTest, setClaimTest] = useState('')
  const [claimAssisted, setClaimAssisted] = useState(false)
  const [reportCategory, setReportCategory] = useState('其他')
  const [reviewEnv, setReviewEnv] = useState('')
  const [reviewFindings, setReviewFindings] = useState<{ status: 'passed' | 'failed'; actual: string; evidence: string }[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [comment, setComment] = useState('')
  const [commentBusy, setCommentBusy] = useState(false)
  const [requestNote, setRequestNote] = useState('')
  const comments = state.comments.filter((c) => c.ideaId === idea.id)
  const open = (name: typeof modal, s?: Submission) => {
    if (!me) return login()
    setError('')
    setNote('')
    setTarget(s)
    setModal(name)
    if (name === '认领创意') {
      setClaimPlan('')
      setClaimEta('3')
      setClaimTest('')
      setClaimAssisted(false)
    }
    if (name === '提交成果') setSubmissionFiles([])
    if (name === '核验成果' && s) {
      const claimed = state.claims.find((c) => c.id === s.claimId)
      const accept = versions.find((v) => v.version === claimed?.version)?.criteria ?? (claimed?.version === idea.version ? idea.criteria : [])
      setReviewFindings(criteriaListOf(accept).map(() => ({ status: 'passed', actual: '', evidence: '' })))
      setReviewEnv('')
    }
    if (name === '提交成果' && mine) {
      const prev = works.find((w) => w.claimId === mine.id)
      const mineAcceptance =
        versions.find((v) => v.version === mine.version)?.criteria ??
        (mine.version === idea.version ? idea.criteria : [])
      const {
        title,
        version,
        description,
        evidence,
        checklist,
        outcomes,
        usage,
        license,
        demo,
        repo,
        issues,
        source,
        parentId,
        origin,
        sourceRepo,
        sourceCommit,
        dependencies,
        aiDisclosure,
        agentAssisted,
      } = prev ?? emptyWork
      const fallback: AcceptanceOutcome = { actual: '', evidence: '', status: 'untested' }
      const filled = criteriaListOf(mineAcceptance).map((_, i) => ({ ...(outcomes?.[i] ?? fallback) }))
      setWork({
        claimId: mine.id,
        title,
        version,
        description,
        evidence,
        checklist,
        outcomes: filled,
        usage,
        license,
        demo,
        repo,
        issues,
        source,
        parentId,
        origin,
        sourceRepo,
        sourceCommit,
        dependencies,
        aiDisclosure,
        agentAssisted,
      })
    }
  }
  async function run(path: string, body: unknown, message: string) {
    if (!me) return login()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await act(path, body)
      setModal(null)
      toast(message)
    } catch (e) {
      setError(reason(e))
    } finally {
      setBusy(false)
    }
  }
  function confirm(result?: string) {
    if (modal === '取消认领') return run('claim-status', { id: mine?.id, status: 'cancelled' }, '已取消认领')
    if (modal === '认领创意')
      return run(
        'claim',
        { ideaId: idea.id, plan: claimPlan, etaDays: Number(claimEta), testPlan: claimTest, agentAssisted: claimAssisted },
        '已认领创意',
      )
    if (modal === '更新进度') return run('claim-checkin', { id: mine?.id, note }, '进度已更新')
    if (modal === '提交成果') return run('submit', { ...work, artifactIds: submissionFiles }, '成果已提交，等待验收')
    if (modal === '举报')
      return run(
        'report',
        { kind: target ? 'submission' : 'idea', targetId: target?.id ?? idea.id, reason: note, category: reportCategory },
        '举报已提交',
      )
    if (modal === '核验成果')
      return run(
        'review',
        { submissionId: target?.id, result, evidence: note, environment: reviewEnv, findings: reviewFindings },
        result === 'approved' ? '验收通过' : '已发回修改',
      )
  }
  const criteria = (claim?: Claim): Seed['criteria'] =>
    versions.find((v) => v.version === claim?.version)?.criteria ??
    (claim?.version === idea.version ? idea.criteria : '历史标准不可见')
  const feedback = error && (
    <p className="wf-error" role="alert">
      {error}
    </p>
  )
  const reviewClaim = claims.find((c) => c.id === target?.claimId)
  // 发起人验收与独立核验（获指派核验者/管理员）分别措辞；内部 modal 键、接口与状态键保持不变。
  const reviewIndependent = !!target && !author && !!(target.assignedToMe || me?.admin)
  const reviewActionLabel = reviewIndependent ? '核验成果' : '验收成果'
  const reviewNoteLabel = reviewIndependent ? '核验意见' : '验收意见'
  const reviewCriteria = criteriaListOf(criteria(reviewClaim))
  const mineGranted = state.grants.some((g) => g.ideaId === idea.id && g.userId === me?.id)
  const protectedCount = (idea as Idea & { protectedArtifactCount?: number }).protectedArtifactCount ?? 0
  return (
    <div className="wf">
      <a className="wf-back" href="#/ideas">
        <ArrowLeft size={16} />
        创意广场
      </a>
      <div className="wf-grid wf-detail">
        <div className="wf-heading">
          {idea.teamWork && <b className="wf-badge">团队作品</b>}
          <Heading idea={idea} />
          <div className="wf-meta">
            <Person state={state} id={idea.authorId} />
            <span>发布于 {date(idea.createdAt)}</span>
            <span>v{idea.version}</span>
            <LinkButton ideaId={idea.id} toast={toast} />
            {author && (
              <a href={'#/edit/' + idea.id}>
                <Pencil size={14} /> 编辑创意
              </a>
            )}
          </div>
          {origin && (
            <a
              className="wf-back"
              href={'#/idea/' + origin.id + (idea.parentSubmissionId ? '/' + idea.parentSubmissionId : '')}
            >
              <GitBranch size={16} />
              源自 {origin.title}
              {idea.parentSubmissionId ? ' · 成果 #' + idea.parentSubmissionId : ''}
            </a>
          )}
        </div>
        <aside className="wf-stack">
          <section className="panel wf-stack">
            <div className="wf-row">
              <h2>{mine ? '我的接力' : '参与接力'}</h2>
              {mine && <b className="wf-badge">{mine.releaseReason === 'timeout' ? '超时释放' : statuses[mine.status]}</b>}
            </div>
            <p className="muted">
              {!mine
                ? '多人可同时认领。认领须提交计划、预计周期和自测方式；认领不会自动解锁受保护源码，需发起人逐人授权。'
                : mine.status === 'pending'
                  ? author
                    ? '这是你自己发起的创意，需要由获指派的核验者或其他管理员核验。即使通过，也不会计入独立重构。'
                    : '已提交成果，等待发起人、指定核验者或管理员核验。'
                  : mine.status === 'approved'
                    ? '验收已通过，可以继续发布衍生创意。'
                    : mine.status === 'cancelled'
                      ? '本次认领已结束；超时未更新进度会自动释放并记录一次违约。'
                      : '按认领时的 v' + mine.version + ' 验收标准实现并提交证据；至少每 72 小时更新一次进度。'}
            </p>
            {mine && mine.plan && (
              <small className="wf-claim-note">
                认领计划：{mine.plan}　预计 {mine.etaDays ?? '—'} 天　已更新进度 {mine.checkinCount ?? 0} 次
                {mine.viaAgent ? ' · 智能体协助' : ''}
              </small>
            )}
            {protectedCount > 0 && me?.id !== idea.authorId && !author && (
              <p className="wf-policy">
                本创意含 {protectedCount} 份受保护材料。认领后才能申请查看，必须由发起人授权，不会自动公开源码。
                {mine && mine.status !== 'cancelled' && !mineGranted ? ' 当前尚未获得授权。' : ''}
              </p>
            )}
            {mine && mine.version !== idea.version && (
              <details>
                <summary>认领时的验收标准</summary>
                <CriteriaView criteria={criteria(mine)} />
              </details>
            )}
            {!mine && (
              <button
                disabled={busy}
                className="btn primary"
                onClick={() => open('认领创意')}
              >
                认领创意
                <ArrowUpRight size={18} />
              </button>
            )}
            {mine?.status === 'claimed' && (
              <button
                disabled={busy}
                className="btn primary"
                onClick={() => run('claim-status', { id: mine.id, status: 'building' }, '已开始开发')}
              >
                开始开发
                <ChevronRight size={16} />
              </button>
            )}
            {mine && ['building', 'changes'].includes(mine.status) && (
              <button className="btn primary" onClick={() => open('提交成果')}>
                <Send size={15} />
                {mine.status === 'changes' ? '重新提交成果' : '提交成果'}
              </button>
            )}
            {mine && ['claimed', 'building', 'changes'].includes(mine.status) && (
              <button className="btn outline" onClick={() => open('更新进度')}>
                更新进度
              </button>
            )}
            <div className="wf-buttons">
              <button
                disabled={busy}
                aria-pressed={fav}
                className="btn outline"
                onClick={() => run('favorite', { ideaId: idea.id }, fav ? '已取消收藏' : '已收藏')}
              >
                <Bookmark size={16} fill={fav ? 'currentColor' : 'none'} />
                {fav ? '已收藏' : '收藏'}
              </button>
              <a className="btn outline" href={'#/fork/' + idea.id}>
                <GitBranch size={16} />
                再创作
              </a>
            </div>
            <div className="wf-row">
              <button className="wf-link" onClick={() => open('举报')}>
                <Flag size={14} />
                举报创意
              </button>
              {mine && ['building', 'claimed', 'changes'].includes(mine.status) && (
                <button className="wf-link" onClick={() => open('取消认领')}>
                  取消认领
                </button>
              )}
            </div>
            {!modal && feedback}
          </section>
          <details className="panel" open={claims.length > 0}>
            <summary>认领情况 · {claims.length}</summary>
            {!claims.length && <small>还没有人认领</small>}
            {claims.map((c) => (
              <div key={c.id} className="wf-claim-note">
                <div className="wf-row">
                  <Person state={state} id={c.userId} />
                  <small>
                    {c.releaseReason === 'timeout' ? '超时释放' : statuses[c.status]} · v{c.version} · 进度更新 {c.checkinCount ?? 0} 次
                    {c.viaAgent ? ' · 智能体协助' : ''}
                  </small>
                </div>
                {c.status !== 'cancelled' && c.plan && (
                  <small className="wf-claim-note">
                    计划：{c.plan}　预计 {c.etaDays ?? '—'} 天　自测：{c.testPlan || '未填写'}
                  </small>
                )}
                {author && c.userId !== idea.authorId && c.status !== 'cancelled' && (
                  <button
                    className="wf-link"
                    disabled={busy}
                    onClick={() =>
                      run(
                        'grant-access',
                        { claimId: c.id, value: !state.grants.some((g) => g.ideaId === idea.id && g.userId === c.userId) },
                        state.grants.some((g) => g.ideaId === idea.id && g.userId === c.userId)
                          ? '已撤销该认领者的材料查看授权'
                          : '已授权该认领者查看受保护材料',
                      )
                    }
                  >
                    {state.grants.some((g) => g.ideaId === idea.id && g.userId === c.userId) ? '撤销材料授权' : '授权查看受保护材料'}
                  </button>
                )}
              </div>
            ))}
          </details>
        </aside>
        <div className="wf-stack wf-main">
          <div className="panel">
            <Content idea={idea} />
            <AttachmentsGallery items={state.artifacts.filter((a) => a.ideaId === idea.id && a.submissionId === null)} title="初始材料与公开预览" />
          </div>
          <Lineage state={state} idea={idea} />
          <h2>实现成果 · {works.length}</h2>
          {!works.length && (
            <div className="panel muted">暂时没有成果。认领后开始开发，就能提交第一份实现。</div>
          )}
          {works.map((s) => {
            const claim = state.claims.find((c) => c.id === s.claimId)
            const eligible =
              (author || me?.admin || s.assignedToMe) && s.userId !== me?.id && s.status === 'pending'
            const verdict = state.reviews.find((r) => r.submissionId === s.id)
            const verdictLabel =
              s.status === 'approved'
                ? verdict?.capacity === 'author'
                  ? '发起人已接受'
                  : verdict?.capacity === 'legacy'
                    ? '历史验收通过'
                    : '独立核验通过'
                : statuses[s.status]
            return (
              <article id={'work-' + s.id} className="panel wf-stack" key={s.id}>
                <div className="wf-row">
                  <h3>
                    #{s.id} {s.title} · {s.version}
                  </h3>
                  <b className={'wf-badge wf-' + s.status}>{verdictLabel}</b>
                </div>
                <div className="wf-meta">
                  <Person state={state} id={s.userId} />
                  <span>{s.teamWork ? '团队作品' : s.userId === idea.authorId ? '原作者实现' : '其他用户实现'}</span>
                  <span>
                    创意 v{claim?.version} · {date(s.createdAt)}
                  </span>
                  {s.parentId &&
                    (works.some((w) => w.id === s.parentId) ? (
                      <a href={'#/idea/' + idea.id + '/' + s.parentId}>重构自成果 #{s.parentId}</a>
                    ) : (
                      <span>来源成果暂不可见</span>
                    ))}
                </div>
                {s.userId === idea.authorId && s.status === 'pending' && (
                  <p className="muted">原作者实现，须由指定核验者或其他管理员核验，不计入独立重构。</p>
                )}
                {s.restricted ? (
                  <p className="wf-policy">受保护的交付包：仅发起人、实现者、被指派核验者与运营管理员可查看正文、逐项证据和附件。</p>
                ) : (
                  <>
                <Text>{s.description}</Text>
                <details open={eligible}>
                  <summary>实现与验收证据</summary>
                  <dl>
                    {s.demo && (
                      <>
                        <dt>演示链接</dt>
                        <dd>
                          <External href={s.demo} />
                        </dd>
                      </>
                    )}
                    {s.repo && (
                      <>
                        <dt>代码仓库</dt>
                        <dd>
                          <External href={s.repo} />
                        </dd>
                      </>
                    )}
                    <dt>复现步骤</dt>
                    <dd>
                      <Text>{s.usage}</Text>
                    </dd>
                    {Array.isArray(s.outcomes) && s.outcomes.length > 0 ? (
                      <>
                        <dt>逐项自测与证据</dt>
                        <dd>
                          <OutcomesView outcomes={s.outcomes} />
                        </dd>
                      </>
                    ) : (
                      <>
                        <dt>完成情况</dt>
                        <dd>
                          <Text>{s.checklist}</Text>
                        </dd>
                        <dt>验收证据</dt>
                        <dd>
                          <Text>{s.evidence}</Text>
                        </dd>
                      </>
                    )}
                    {s.issues && (
                      <>
                        <dt>已知问题</dt>
                        <dd>{s.issues}</dd>
                      </>
                    )}
                    {s.source && (
                      <>
                        <dt>来源说明</dt>
                        <dd>{s.source}</dd>
                      </>
                    )}
                    <dt>使用许可</dt>
                    <dd>{s.license}</dd>
                    {s.origin && (
                      <>
                        <dt>来源与许可声明</dt>
                        <dd>
                          {s.origin === 'original' ? '原创' : s.origin === 'derived' ? '基于上游改编' : '重写'}
                          {s.sourceRepo ? ' · ' + s.sourceRepo : ''}
                          {s.sourceCommit ? ' @ ' + s.sourceCommit : ''}
                          {s.dependencies ? ' · 第三方依赖：' + s.dependencies : ''}
                          {s.aiDisclosure ? ' · AI 说明：' + s.aiDisclosure : ''}
                        </dd>
                      </>
                    )}
                  </dl>
                  <small>外部链接与代码由提交者提供，请自行判断是否可信。</small>
                </details>
                <AttachmentsGallery items={state.artifacts.filter((a) => a.submissionId === s.id)} title="交付包附件" />
                {s.agentAssisted && <small className="wf-claim-note">本次交付由智能体协助（{s.agentLabel || '已标注'}）</small>}
                  </>
                )}
                {state.reviews
                  .filter((r) => r.submissionId === s.id)
                  .map((r) => (
                    <div className="wf-criteria" key={r.id}>
                      <div className="wf-meta">
                        <Person state={state} id={r.userId} />
                        {
                          { author: '发起人', admin: '管理员', assigned: '指定核验者', legacy: '' }[
                            r.capacity
                          ]
                        }
                        {r.capacity === 'author' ? '验收' : '核验'} · {statuses[r.result]} · {date(r.createdAt)}
                      </div>
                      {r.environment && <small>复现环境：{r.environment}</small>}
                      {Array.isArray(r.findings) && r.findings.length > 0 && (
                        <ol className="wf-criteria-list">
                          {r.findings.map((f, i) => (
                            <li key={i}>
                              <b>第 {i + 1} 项 · {f.status === 'passed' ? '通过' : '未通过'}</b>
                              <small>复现结果：{f.actual}　证据：{f.evidence}</small>
                            </li>
                          ))}
                        </ol>
                      )}
                      <Text>{r.evidence}</Text>
                    </div>
                  ))}
                <div className="wf-row">
                  {s.assignedToMe && <span className="wf-badge">本版本由你核验</span>}
                  {author && s.status === 'pending' && s.userId !== me?.id && (
                    state.reviewRequests.includes(s.id) ? (
                      <span className="wf-badge">已申请独立核验</span>
                    ) : (
                      <>
                        <input
                          aria-label={'独立核验说明 ' + s.id}
                          placeholder="希望独立核验者重点复现什么"
                          maxLength={500}
                          value={requestNote}
                          onChange={(e) => setRequestNote(e.target.value)}
                          style={{ maxWidth: 260 }}
                        />
                        <button
                          className="btn outline"
                          disabled={!requestNote.trim()}
                          onClick={async () => {
                            try {
                              await act('request-review', { submissionId: s.id, note: requestNote.trim() })
                              setRequestNote('')
                              toast('已提交独立核验申请，等待运营指派')
                            } catch (e) {
                              toast((e as Error).message)
                            }
                          }}
                        >
                          申请独立核验
                        </button>
                      </>
                    )
                  )}
                  {eligible && (
                    <button className="btn primary" onClick={() => open('核验成果', s)}>
                      {!author && (s.assignedToMe || me?.admin) ? '核验成果' : '验收成果'}
                    </button>
                  )}
                  {s.status === 'approved' && (
                    <a className="btn outline" href={'#/fork/' + idea.id + '/' + s.id}>
                      <Plus size={16} />
                      基于成果再创作
                    </a>
                  )}
                  <LinkButton ideaId={idea.id} workId={s.id} toast={toast} />
                  <button className="wf-link" onClick={() => open('举报', s)}>
                    <Flag size={14} />
                    举报成果
                  </button>
                </div>
              </article>
            )
          })}
          <section className="panel wf-stack" aria-label="讨论与问答">
            <h2>讨论与问答 · {comments.length}</h2>
            {!comments.length && <p className="muted">还没有讨论。可以在这里向发起人或实现者提问。</p>}
            {comments.map((c) => (
              <div className="wf-criteria" key={c.id}>
                <div className="wf-meta">
                  <Person state={state} id={c.userId} />
                  <span>{date(c.createdAt)}</span>
                </div>
                <Text>{c.body}</Text>
              </div>
            ))}
            {me ? (
              <form
                className="wf-stack"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (!comment.trim() || commentBusy) return
                  setCommentBusy(true)
                  try {
                    await act('comment', { ideaId: idea.id, body: comment.trim() })
                    setComment('')
                    toast('评论已发表')
                  } catch (e) {
                    toast((e as Error).message)
                  } finally {
                    setCommentBusy(false)
                  }
                }}
              >
                <Field label="评论内容" value={comment} set={setComment} rows={2} max={2000} />
                <button className="btn outline" disabled={!comment.trim() || commentBusy}>
                  发表评论
                </button>
              </form>
            ) : (
              <button className="wf-link" onClick={login}>
                登录后参与讨论
              </button>
            )}
          </section>
          <section className="panel wf-stack">
            <h2>
              <History size={19} />
              版本与贡献
            </h2>
            <details>
              <summary>版本记录 · {versions.length}</summary>
              {versions.map((v) => (
                <details key={v.version}>
                  <summary>
                    v{v.version} · {date(v.updatedAt)} · {v.title}
                  </summary>
                  <p>{v.summary}</p>
                  <Content idea={v} />
                </details>
              ))}
            </details>
            <div className="wf-timeline">
              {entries.map((e) => (
                <div key={e.id}>
                  <small>
                    {date(e.createdAt)} · v{e.version}
                  </small>
                  <div>
                    <Person state={state} id={e.userId} />　{e.action}
                    {e.submissionId ? ' · 成果 #' + e.submissionId : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
      {modal && (
        <Dialog
          title={modal === '核验成果' ? reviewActionLabel : modal}
          close={() => {
            if (!busy) {
              setError('')
              setModal(null)
            }
          }}
        >
          <form
            className="wf-stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (modal !== '核验成果') void confirm()
            }}
          >
            {modal === '取消认领' && <p>确认取消本次认领吗？已有贡献记录仍会保留。</p>}
            {modal === '认领创意' && (
              <>
                <p className="wf-policy">认领不是占坑：至少每 72 小时更新一次进度，超时未更新会自动释放并记录一次违约。认领不会自动解锁受保护源码。</p>
                <Field label="实现计划" required value={claimPlan} set={setClaimPlan} rows={3} placeholder="准备怎么做、先交付什么（至少 10 个字）" />
                <label className="wf-field">
                  <span>预计周期（天）<i aria-hidden="true"> *</i></span>
                  <input aria-label="预计周期" type="number" min={1} max={30} value={claimEta} onChange={(e) => setClaimEta(e.target.value)} />
                </label>
                <Field label="自测与验收方式" required value={claimTest} set={setClaimTest} rows={3} placeholder="准备如何逐项自测、提供什么证据（至少 10 个字）" />
                <label className="wf-check">
                  <input type="checkbox" checked={claimAssisted} onChange={(e) => setClaimAssisted(e.target.checked)} /> 本次认领有智能体协助（如实标注）
                </label>
              </>
            )}
            {modal === '更新进度' && (
              <Field label="进度说明" required value={note} set={setNote} rows={4} placeholder="写清已完成、下一步与阻塞（至少 5 个字）；更新后重新计时 72 小时" />
            )}
            {modal === '举报' && (
              <>
                <label className="wf-field">
                  <span>举报类型</span>
                  <select aria-label="举报类型" value={reportCategory} onChange={(e) => setReportCategory(e.target.value)}>
                    {['其他', '抄袭或未授权转载', '倒卖或许可证侵权', '虚假交付'].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <Field
                  label="举报原因"
                  required
                  value={note}
                  set={setNote}
                  rows={4}
                  placeholder="请说明具体问题、原作品或上游许可证线索，便于管理员核查。"
                />
              </>
            )}
            {modal === '提交成果' && (
              <>
                <div className="wf-criteria">
                  <h3>验收标准 · v{mine?.version}</h3>
                  <CriteriaView criteria={criteria(mine)} />
                </div>
                <WorkFields work={work} set={setWork} approved={approved} criteria={criteria(mine)} />
                <Attachments state={state} refresh={refresh} scope="submission" selected={submissionFiles} setSelected={setSubmissionFiles} />
              </>
            )}
            {modal === '核验成果' && target && (
              <>
                <h3>
                  {target.title} · {target.version}
                </h3>
                <div className="wf-criteria">
                  <h3>验收标准 · v{reviewClaim?.version}</h3>
                  <CriteriaView criteria={criteria(reviewClaim)} />
                </div>
                <div>
                  <h3>完成情况与验收证据</h3>
                  <AttachmentsGallery items={state.artifacts.filter((a) => a.submissionId === target.id)} title="交付包附件（只读）" />
                  {Array.isArray(target.outcomes) && target.outcomes.length > 0 ? (
                    <OutcomesView outcomes={target.outcomes} />
                  ) : (
                    <>
                      <Text>{target.checklist}</Text>
                      <Text>{target.evidence}</Text>
                    </>
                  )}
                </div>
                {reviewCriteria.length > 0 && (
                  <div className="wf-stack">
                    <h3>逐项核验（共 {reviewCriteria.length} 项）</h3>
                    {reviewCriteria.map((c, i) => {
                      const f = reviewFindings[i] ?? { status: 'passed', actual: '', evidence: '' }
                      const update = (key: 'status' | 'actual' | 'evidence', value: string) =>
                        setReviewFindings((old) => reviewCriteria.map((_, j) => (j === i ? { ...(old[j] ?? f), [key]: value } : old[j] ?? { status: 'passed', actual: '', evidence: '' })))
                      return (
                        <fieldset className="wf-criterion" key={i}>
                          <legend>第 {i + 1} 项 · {c.expected}</legend>
                          <small>判定：{c.method}　所需证据：{c.requiredEvidence}</small>
                          <label className="wf-field">
                            <span>第{i + 1}项核验结果</span>
                            <select aria-label={`第${i + 1}项核验结果`} value={f.status} onChange={(e) => update('status', e.target.value)}>
                              <option value="passed">通过</option>
                              <option value="failed">未通过</option>
                            </select>
                          </label>
                          <Field required label={`第${i + 1}项复现结果`} value={f.actual} set={(v) => update('actual', v)} rows={2} placeholder="实际复现看到了什么" />
                          <Field required label={`第${i + 1}项核验证据`} value={f.evidence} set={(v) => update('evidence', v)} rows={2} placeholder="证据核对结果或差异记录" />
                        </fieldset>
                      )
                    })}
                  </div>
                )}
                <Field label="复现环境" required={reviewCriteria.length > 0} value={reviewEnv} set={setReviewEnv} rows={2} placeholder="系统、浏览器或运行环境，例如 Edge 1366 / Windows 11" />
                <Field
                  label={reviewNoteLabel}
                  required
                  value={note}
                  set={setNote}
                  rows={4}
                  placeholder={
                    reviewIndependent
                      ? '请逐条记录你实际核验的步骤、结果和证据，或需要修正的问题。'
                      : '请写下你实际验收的步骤、结果，或需要实现者修正的问题。'
                  }
                />
              </>
            )}
            {feedback}
            {modal === '核验成果' ? (
              <div className="wf-buttons">
                <button
                  type="button"
                  disabled={busy || !note.trim()}
                  className="btn outline"
                  onClick={() => confirm('changes')}
                >
                  需要修改
                </button>
                <button
                  type="button"
                  disabled={busy || !note.trim()}
                  className="btn primary"
                  onClick={() => confirm('approved')}
                >
                  <Check size={16} />
                  验收通过
                </button>
              </div>
            ) : (
              <button className="btn primary" disabled={busy}>
                {modal === '取消认领'
                  ? '确认取消'
                  : modal === '举报'
                    ? '提交举报'
                    : modal === '认领创意'
                      ? '提交认领'
                      : modal === '更新进度'
                        ? '提交进度'
                        : '提交验收'}
              </button>
            )}
          </form>
        </Dialog>
      )}
    </div>
  )
}
