import type { AcceptanceCriterion } from './contract'
import type { Seed } from './types'

// Single source of truth for editor validation, publish readiness, snapshots
// and local backup keys. Everything here is pure so it can be tested in Node.

export const CRITERION_FIELDS = [
  { key: 'input', label: '输入' },
  { key: 'expected', label: '预期输出' },
  { key: 'method', label: '判定方法' },
  { key: 'tolerance', label: '容忍范围' },
  { key: 'requiredEvidence', label: '所需证据' },
] as const

export type CriterionKey = (typeof CRITERION_FIELDS)[number]['key']

export type RequiredKey =
  | 'title'
  | 'summary'
  | 'description'
  | 'category'
  | 'license'
  | 'origin'
  | 'sourceRepo'
  | 'sourceCommit'
  | 'aiDisclosure'
  | 'progress'
  | 'helpNeeded'
  | 'link'
  | 'criteria'

export interface ReadinessOptions {
  // Mirrors the server's production policy switch. Legacy fixture servers run
  // with RELAY_ANTI_ABUSE=off and expose antiAbuse=false in state.
  strict?: boolean
}

export interface MissingField {
  key: RequiredKey
  label: string
  detail?: string
}

export interface PublishReadiness {
  done: number
  total: number
  ready: boolean
  missing: MissingField[]
}

export interface CriteriaGap {
  index: number
  fields: CriterionKey[]
}

export type SaveMode = 'draft' | 'publish'

export interface SaveValidation {
  ok: boolean
  mode: SaveMode
  readiness: PublishReadiness
  missing: MissingField[]
  message: string
  // Field keys for aria-invalid: plain keys, or criterion.<index>.<field>.
  invalid: string[]
}

const CRITERION_LABELS: Record<CriterionKey, string> = {
  input: '输入',
  expected: '预期输出',
  method: '判定方法',
  tolerance: '容忍范围',
  requiredEvidence: '所需证据',
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function criteriaGaps(criteria: AcceptanceCriterion[]): CriteriaGap[] {
  const gaps: CriteriaGap[] = []
  criteria.forEach((criterion, index) => {
    const fields = CRITERION_FIELDS.filter(({ key }) => !text(criterion?.[key]).trim()).map(({ key }) => key)
    if (fields.length) gaps.push({ index, fields })
  })
  return gaps
}

function criteriaDetail(criteria: AcceptanceCriterion[]): string {
  if (!criteria.length) return '至少填写 1 项'
  return criteriaGaps(criteria)
    .map(({ index, fields }) => `第 ${index + 1} 项缺少：${fields.map((key) => CRITERION_LABELS[key]).join('、')}`)
    .join('；')
}

export function requiredTotal(kind: Seed['kind'], data?: Pick<Seed, 'origin'>, strict = false): number {
  let total = kind === 'help' ? 9 : 6
  if (strict) {
    total += 2
    if (data?.origin === 'derived' || data?.origin === 'rewrite') total += 2
  }
  return total
}

// Publish readiness: five base fields + one complete acceptance criterion
// (at least one item, all five subfields non-empty); help posts additionally
// count current progress, help needed and the material link one by one.
// Under the production anti-abuse policy, structured provenance and minimum
// title/summary/description lengths are also enforced by the server; mirror
// them here so the progress meter and error summary stay truthful.
export function publishReadiness(
  data: Seed,
  criteria: AcceptanceCriterion[],
  options: ReadinessOptions = {},
): PublishReadiness {
  const strict = !!options.strict
  const missing: MissingField[] = []
  const minimum: Partial<Record<RequiredKey, number>> = { title: 4, summary: 8, description: 20 }
  const base: [RequiredKey, string, string | undefined][] = [
    ['title', '创意标题', data.title],
    ['summary', '一句话介绍', data.summary],
    ['description', '创意描述', data.description],
    ['category', '分类', data.category],
    ['license', '使用许可', data.license],
  ]
  for (const [key, label, value] of base) {
    const trimmed = text(value).trim()
    if (!trimmed) {
      missing.push({ key, label })
      continue
    }
    const min = minimum[key]
    if (strict && min && Array.from(trimmed).length < min) {
      missing.push({ key, label, detail: `至少 ${min} 个字` })
    }
  }
  if (strict) {
    const origin = text(data.origin).trim()
    const aiDisclosure = text(data.aiDisclosure).trim()
    if (!origin) missing.push({ key: 'origin', label: '来源类型' })
    if (Array.from(aiDisclosure).length < 2) {
      missing.push({
        key: 'aiDisclosure',
        label: 'AI 辅助说明',
        detail: aiDisclosure ? '至少 2 个字' : undefined,
      })
    }
    if (origin === 'derived' || origin === 'rewrite') {
      if (!text(data.sourceRepo).trim()) missing.push({ key: 'sourceRepo', label: '上游仓库或来源链接' })
      if (!text(data.sourceCommit).trim()) missing.push({ key: 'sourceCommit', label: '上游提交号或版本' })
    }
  }
  if (data.kind === 'help') {
    const help: [RequiredKey, string, string | undefined][] = [
      ['progress', '当前进度', data.progress],
      ['helpNeeded', '需要帮助', data.helpNeeded],
      ['link', '半成品材料链接', data.link],
    ]
    for (const [key, label, value] of help) {
      if (!text(value).trim()) missing.push({ key, label })
    }
  }
  const detail = criteriaDetail(criteria)
  if (detail) missing.push({ key: 'criteria', label: '验收条件', detail })
  const total = requiredTotal(data.kind, data, strict)
  return { done: total - missing.length, total, ready: missing.length === 0, missing }
}

// Drafts keep the existing product rule: only a title is required. Publishing
// is checked against the same readiness used by the progress display, and the
// server keeps its own strict validation as the final gate.
export function validateSave(
  mode: SaveMode,
  data: Seed,
  criteria: AcceptanceCriterion[] = [],
  options: ReadinessOptions = {},
): SaveValidation {
  const readiness = publishReadiness(data, criteria, options)
  if (mode === 'draft') {
    const ok = !!text(data.title).trim()
    const missing: MissingField[] = ok ? [] : [{ key: 'title', label: '创意标题' }]
    return {
      ok,
      mode,
      readiness,
      missing,
      message: ok ? '' : '请填写：创意标题',
      invalid: ok ? [] : ['title'],
    }
  }
  const missing = readiness.missing
  const ok = missing.length === 0
  const message = ok
    ? ''
    : '请填写：' + missing.map((item) => (item.detail ? `${item.label}（${item.detail}）` : item.label)).join('、')
  const invalid: string[] = []
  for (const item of missing) {
    if (item.key !== 'criteria') {
      invalid.push(item.key)
      continue
    }
    if (!criteria.length) {
      invalid.push('criteria')
      continue
    }
    for (const gap of criteriaGaps(criteria)) {
      for (const field of gap.fields) invalid.push(`criterion.${gap.index}.${field}`)
    }
  }
  return { ok, mode, readiness, missing, message, invalid }
}

export function parseTags(tagLine: string): string[] {
  return Array.from(new Set(tagLine.split(/[，,、\s]+/).filter(Boolean)))
}

// Payload snapshot sent to the API and used for dirty tracking. The key order
// is deterministic because both sides come from this same function.
export type EditorPayload = Seed & { artifactIds: number[]; agentAssisted: boolean }

export interface PayloadExtras {
  artifactIds?: number[]
  agentAssisted?: boolean
}

export function buildPayload(
  data: Seed,
  criteria: AcceptanceCriterion[],
  tagLine: string,
  extras: PayloadExtras = {},
): EditorPayload {
  return {
    ...data,
    criteria: criteria.map((criterion) => ({ ...criterion })),
    tags: parseTags(tagLine),
    artifactIds: [...(extras.artifactIds ?? [])],
    agentAssisted: !!extras.agentAssisted,
  }
}

export function serializePayload(payload: EditorPayload): string {
  return JSON.stringify(payload)
}

export function isDirty(payload: EditorPayload, baseline: string): boolean {
  return serializePayload(payload) !== baseline
}

export type BackupMode = 'new' | 'template' | 'fork' | 'edit'

export interface BackupContext {
  userId?: number | null
  mode: BackupMode
  ideaId?: number | null
  template?: Pick<Seed, 'title' | 'summary' | 'description' | 'category'> & { kind?: string } | null
  parentId?: number | null
  parentSubmissionId?: number | null
}

// Small deterministic FNV-1a hash so templates (which have no route id passed
// down) still get a stable per-template key.
export function stableHash(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

export function editorBackupKey(context: BackupContext): string {
  const user = context.userId == null ? 'anon' : 'u' + context.userId
  let scope: string = context.mode
  if (context.mode === 'edit') {
    scope += '.' + (context.ideaId ?? 0)
  } else if (context.mode === 'template') {
    const template = context.template
    scope += '.' + stableHash(
      [template?.title, template?.summary, template?.description, template?.category, template?.kind]
        .map((value) => text(value))
        .join('\n'),
    )
  } else if (context.mode === 'fork') {
    scope += '.' + (context.parentId ?? 0) + (context.parentSubmissionId ? '.s' + context.parentSubmissionId : '')
  }
  return 'idearelay.editor.v1.' + user + '.' + scope
}

export interface EditorDraftState {
  data: Seed
  criteria: AcceptanceCriterion[]
  tagLine: string
  artifactIds?: number[]
  agentAssisted?: boolean
}

export interface BackupSnapshot {
  state: EditorDraftState
  savedAt: number
}

export function makeBackup(state: EditorDraftState, savedAt: number): string {
  const data: Seed = { ...state.data, criteria: [], tags: parseTags(state.tagLine) }
  return JSON.stringify({
    v: 1,
    at: savedAt,
    data,
    criteria: state.criteria,
    tagLine: state.tagLine,
    artifactIds: state.artifactIds ?? [],
    agentAssisted: !!state.agentAssisted,
  })
}

// Local storage is untrusted input after upgrades or manual edits: rebuild a
// complete Seed with string fields instead of trusting the parsed shape.
export function parseBackup(raw: string | null): BackupSnapshot | null {
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.v !== 1) return null
  if (typeof record.at !== 'number' || !Number.isFinite(record.at) || record.at <= 0) return null
  if (typeof record.tagLine !== 'string') return null
  const source = record.data
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return null
  if (!Array.isArray(record.criteria)) return null
  const d = source as Record<string, unknown>
  const tagLine = record.tagLine
  if (record.artifactIds !== undefined && !Array.isArray(record.artifactIds)) return null
  const artifactIds: number[] = []
  for (const item of (record.artifactIds ?? []).slice(0, 100)) {
    if (typeof item !== 'number' || !Number.isFinite(item) || item <= 0) return null
    artifactIds.push(item)
  }
  const agentAssisted = record.agentAssisted === true
  const criteria: AcceptanceCriterion[] = []
  for (const item of record.criteria.slice(0, 20)) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null
    const c = item as Record<string, unknown>
    criteria.push({
      input: text(c.input),
      expected: text(c.expected),
      method: text(c.method),
      tolerance: text(c.tolerance),
      requiredEvidence: text(c.requiredEvidence),
    })
  }
  const data: Seed = {
    kind: d.kind === 'help' ? 'help' : 'idea',
    title: text(d.title),
    summary: text(d.summary),
    description: text(d.description),
    progress: text(d.progress),
    helpNeeded: text(d.helpNeeded),
    problem: text(d.problem),
    audience: text(d.audience),
    outcome: text(d.outcome),
    criteria: [],
    category: text(d.category),
    tags: parseTags(tagLine),
    references: text(d.references),
    source: text(d.source),
    license: text(d.license),
    link: text(d.link),
    parentId: typeof d.parentId === 'number' && Number.isFinite(d.parentId) ? d.parentId : null,
    parentSubmissionId:
      typeof d.parentSubmissionId === 'number' && Number.isFinite(d.parentSubmissionId) ? d.parentSubmissionId : null,
    origin: text(d.origin),
    sourceRepo: text(d.sourceRepo),
    sourceCommit: text(d.sourceCommit),
    dependencies: text(d.dependencies),
    aiDisclosure: text(d.aiDisclosure),
    agentAssisted,
  }
  return { state: { data, criteria, tagLine, artifactIds, agentAssisted }, savedAt: record.at }
}

export function formatSaveTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return pad(date.getHours()) + ':' + pad(date.getMinutes())
}
