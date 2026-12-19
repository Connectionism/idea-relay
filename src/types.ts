import type { AcceptanceCriterion, AcceptanceOutcome } from './contract'
export interface User {
  id: number
  name: string
  bio: string
  admin: boolean
  sandbox: boolean
}
export interface Me extends User {
  email: string
  emailVerified: boolean
  standing?: 'new' | 'trusted' | 'restricted' | 'frozen'
}
export interface Seed {
  kind?: 'idea' | 'help'
  title: string
  summary: string
  description: string
  progress?: string
  helpNeeded?: string
  problem: string
  audience: string
  outcome: string
  criteria: string | AcceptanceCriterion[]
  category: string
  tags: string[]
  references: string
  source: string
  license: string
  link: string
  parentId: number | null
  parentSubmissionId: number | null
  origin?: string
  sourceRepo?: string
  sourceCommit?: string
  dependencies?: string
  aiDisclosure?: string
  agentAssisted?: boolean
  automationSource?: string
  agentLabel?: string
}
export interface Idea extends Seed {
  teamWork: boolean
  protectedArtifactCount?: number
  id: number
  authorId: number
  createdAt: string
  updatedAt: string
  version: number
  draft: boolean
  featured: boolean
}
export interface Claim {
  id: number
  ideaId: number
  userId: number
  version: number
  status: 'claimed' | 'building' | 'pending' | 'changes' | 'approved' | 'cancelled'
  createdAt: string
  plan?: string
  etaDays?: number | null
  testPlan?: string
  lastCheckinAt?: string | null
  checkinCount?: number
  releaseReason?: string | null
  viaAgent?: boolean
  agentLabel?: string
}
export interface Work {
  claimId: number
  title: string
  description: string
  demo: string
  repo: string
  evidence: string
  usage: string
  checklist: string
  outcomes?: AcceptanceOutcome[] | null
  issues: string
  license: string
  version: string
  source: string
  parentId: number | null
  visibility?: string
  origin?: string
  sourceRepo?: string
  sourceCommit?: string
  dependencies?: string
  aiDisclosure?: string
  agentAssisted?: boolean
  agentLabel?: string
  automationSource?: string
}
export interface Submission extends Work {
  teamWork: boolean
  assignedToMe: boolean
  id: number
  createdAt: string
  userId: number
  ideaId: number
  status: 'pending' | 'changes' | 'approved'
  restricted?: boolean
  visibility?: string
}
export interface Review {
  capacity: 'author' | 'admin' | 'assigned' | 'legacy'
  id: number
  submissionId: number
  userId: number
  result: 'changes' | 'approved'
  evidence: string
  createdAt: string
  findings?: { status: 'passed' | 'failed'; actual: string; evidence: string }[]
  environment?: string
}
export interface Entry {
  id: number
  ideaId: number
  userId: number
  version: number
  submissionId: number | null
  action: string
  createdAt: string
}
export interface State {
  publicBeta: boolean
  trial: boolean
  antiAbuse: boolean
  me: Me | null
  users: User[]
  ideas: Idea[]
  versions: Idea[]
  claims: Claim[]
  submissions: Submission[]
  reviews: Review[]
  contributions: Entry[]
  favorites: number[]
  comments: { id: number; ideaId: number; userId: number; body: string; createdAt: string; own: boolean }[]
  notifications: { id: number; body: string; link: string; createdAt: string; readAt: string | null }[]
  reviewRequests: number[]
  artifacts: Artifact[]
  grants: IdeaGrant[]
  claimUpdates: ClaimUpdate[]
  agentTokens: AgentToken[]
  myAppeals: Appeal[]
  myBreachCount: number
  metrics: {
    users: number
    ideas: number
    submissions: number
    self: number
    independent: number
    vib: number
    weeklyVib: number
    verifiedSeeds: number
  }
}
export interface Artifact {
  id: number
  ownerId: number
  scope: 'idea' | 'submission'
  ideaId: number | null
  version: number | null
  submissionId: number | null
  filename: string
  mime: string
  size: number
  sha256: string
  visibility: 'public' | 'protected'
  details: { entries?: number; totalUncompressed?: number; files?: { name: string; size: number }[] }
  createdAt: string
}
export interface IdeaGrant {
  ideaId: number
  userId: number
  grantedBy: number
  grantedAt: string
}
export interface ClaimUpdate {
  id: number
  claimId: number
  userId: number
  note: string
  viaAgent: boolean
  createdAt: string
}
export interface AgentToken {
  id: number
  userId?: number
  userName?: string
  label: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}
export interface Appeal {
  id: number
  userId?: number
  userName?: string
  standing?: string
  reason: string
  status: 'open' | 'accepted' | 'rejected'
  createdAt: string
  resolvedAt?: string | null
  resolution?: string
}
export interface AdminData {
  users: (User & { disabled: boolean; standing: string })[]
  ideas: { id: number; title: string; hidden: boolean; featured: boolean }[]
  submissions: { id: number; title: string; hidden: boolean; ideaId: number; userId: number; createdAt: string; artifactCount: number }[]
  reports: { id: number; userId: number; kind: string; targetId: number; reason: string; category?: string; closed: boolean }[]
  artifacts: Artifact[]
  riskEvents: { id: number; userId: number | null; userName: string | null; type: string; detail: string; sourceKey: string; userAgent: string; createdAt: string }[]
  appeals: Appeal[]
  agentTokens: AgentToken[]
  logs: { id: number; userId: number; action: string; createdAt: string }[]
}
export interface PageProps {
  state: State
  act: (path: string, body?: unknown) => Promise<{ id?: number; notice?: string; demoCode?: string; token?: string; label?: string; scopes?: string[] }>
  login: () => void
  toast: (message: string) => void
  refresh: () => Promise<void>
}
export const categories = [
  'AI 应用',
  '智能体',
  '效率工具',
  '创意设计',
  '教育学习',
  '内容创作',
  '商业创新',
  '开源项目',
  '其他',
]
export const statuses = {
  claimed: '已认领',
  building: '开发中',
  pending: '待验收',
  changes: '需要修改',
  approved: '验收通过',
  cancelled: '已取消',
}
