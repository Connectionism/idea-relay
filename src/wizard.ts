import type { AcceptanceCriterion } from './contract'

export type WizardKind = 'idea' | 'help'
export type CriterionField = keyof AcceptanceCriterion

export const TITLE_MAX_LENGTH = 36
export const DEFAULT_TOLERANCE = '不允许误差'
export const DEFAULT_WIZARD_KIND: WizardKind = 'idea'

export const CRITERION_FIELDS: readonly CriterionField[] = [
  'input',
  'expected',
  'method',
  'tolerance',
  'requiredEvidence',
]

export const CRITERION_LABELS: Record<CriterionField, string> = {
  input: '输入/操作步骤',
  expected: '预期输出',
  method: '判定方法',
  tolerance: '容忍范围',
  requiredEvidence: '所需证据',
}

// Keep the same accessible names as the editor's acceptance fields for e2e locators.
export const CRITERION_ACCESSIBLE_SUFFIX: Record<CriterionField, string> = {
  input: '输入',
  expected: '预期输出',
  method: '判定方法',
  tolerance: '容忍范围',
  requiredEvidence: '所需证据',
}

export function criterionAriaLabel(index: number, field: CriterionField): string {
  return `验收条件${index}${CRITERION_ACCESSIBLE_SUFFIX[field]}`
}

export const KIND_LABELS: Record<WizardKind, string> = {
  idea: '创意 / 真实需求',
  help: '半成品求助',
}

export interface WizardDraft {
  kind: WizardKind
  summary: string
  audience: string
  description: string
  progress: string
  helpNeeded: string
  link: string
  criteria: AcceptanceCriterion[]
}

export interface IdeaDraftPayload {
  kind: WizardKind
  title: string
  summary: string
  audience: string
  description: string
  progress: string
  helpNeeded: string
  link: string
  criteria: AcceptanceCriterion[]
  draft: true
}

export function createCriterion(): AcceptanceCriterion {
  return {
    input: '',
    expected: '',
    method: '',
    tolerance: DEFAULT_TOLERANCE,
    requiredEvidence: '',
  }
}

export function createWizardDraft(): WizardDraft {
  return {
    kind: DEFAULT_WIZARD_KIND,
    summary: '',
    audience: '',
    description: '',
    progress: '',
    helpNeeded: '',
    link: '',
    criteria: [createCriterion()],
  }
}

const SENTENCE_END = /[。！？!?…]+|\.+(?=\s|$|[\u3400-\u9fff])/u

// Titles come from the first sentence of the original summary, never replace it.
export function extractTitle(summary: string, maxLength = TITLE_MAX_LENGTH): string {
  const normalized = summary.replace(/\s+/g, ' ').trim()
  if (!normalized) return ''
  const sentence =
    normalized
      .split(SENTENCE_END)
      .map((part) => part.trim())
      .find(Boolean) ?? normalized
  const chars = Array.from(sentence)
  if (chars.length <= maxLength) return sentence
  return chars.slice(0, maxLength).join('').trimEnd() + '…'
}

export function normalizeCriterion(criterion: AcceptanceCriterion): AcceptanceCriterion {
  return {
    input: criterion.input.trim(),
    expected: criterion.expected.trim(),
    method: criterion.method.trim(),
    tolerance: criterion.tolerance.trim(),
    requiredEvidence: criterion.requiredEvidence.trim(),
  }
}

export function isBlankCriterion(criterion: AcceptanceCriterion): boolean {
  const tolerance = criterion.tolerance.trim()
  return (
    !criterion.input.trim() &&
    !criterion.expected.trim() &&
    !criterion.method.trim() &&
    !criterion.requiredEvidence.trim() &&
    (!tolerance || tolerance === DEFAULT_TOLERANCE)
  )
}

export function buildCriteria(rows: readonly AcceptanceCriterion[]): AcceptanceCriterion[] {
  return rows.filter((row) => !isBlankCriterion(row)).map(normalizeCriterion)
}

export function missingCriterionFields(criterion: AcceptanceCriterion): CriterionField[] {
  return CRITERION_FIELDS.filter((field) => !criterion[field].trim())
}

export function isCriterionComplete(criterion: AcceptanceCriterion): boolean {
  return missingCriterionFields(criterion).length === 0
}

export function buildIdeaPayload(form: WizardDraft): IdeaDraftPayload {
  const kind: WizardKind = form.kind === 'help' ? 'help' : 'idea'
  return {
    kind,
    title: extractTitle(form.summary),
    summary: form.summary,
    audience: form.audience.trim(),
    description: form.description.trim(),
    progress: form.progress.trim(),
    helpNeeded: form.helpNeeded.trim(),
    link: kind === 'help' ? form.link.trim() : '',
    criteria: buildCriteria(form.criteria),
    draft: true,
  }
}
