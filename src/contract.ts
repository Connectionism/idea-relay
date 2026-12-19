export const MAX_ACCEPTANCE_ITEMS = 20
export const LICENSE_OPTIONS = ['CC-BY-4.0', 'MIT', 'Apache-2.0', 'AGPL-3.0'] as const
export const LICENSE_LABELS: Record<(typeof LICENSE_OPTIONS)[number], string> = {
  'CC-BY-4.0': 'CC-BY-4.0（署名共享）',
  MIT: 'MIT（宽松开源）',
  'Apache-2.0': 'Apache-2.0（专利授权）',
  'AGPL-3.0': 'AGPL-3.0（网络开源）',
}
export const OUTCOME_STATUSES = ['passed', 'failed', 'untested'] as const
export const OUTCOME_LABELS: Record<(typeof OUTCOME_STATUSES)[number], string> = {
  passed: '通过',
  failed: '未通过',
  untested: '未测',
}

export type License = (typeof LICENSE_OPTIONS)[number]
export type OutcomeStatus = (typeof OUTCOME_STATUSES)[number]

export interface AcceptanceCriterion {
  input: string
  expected: string
  method: string
  tolerance: string
  requiredEvidence: string
}

export interface AcceptanceOutcome {
  actual: string
  evidence: string
  status: OutcomeStatus
}

export type Acceptance =
  | { legacy: true; criteria: string }
  | { legacy: false; criteria: AcceptanceCriterion[] }

export type IdeaContract = Acceptance & { license: License | '' }

export interface WorkContract {
  outcomes: AcceptanceOutcome[] | null
  license: License
}

export function emptyCriterion(): AcceptanceCriterion {
  return { input: '', expected: '', method: '', tolerance: '', requiredEvidence: '' }
}
