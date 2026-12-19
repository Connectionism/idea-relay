import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowUpRight, GitFork, Lightbulb, Package } from 'lucide-react'
import { statuses, type Idea, type State, type Submission } from './types'
import './lineage.css'

type Branch = {
  key: string
  parent: string | null
  unavailable: boolean
  data: Idea | Submission
  children: Branch[]
  previous: Submission[]
}

const ideaKey = (id: number) => 'idea-' + id
const workKey = (id: number) => 'submission-' + id
const isWork = (item: Idea | Submission): item is Submission => 'claimId' in item
const href = (item: Idea | Submission) => '#/idea/' + (isWork(item) ? item.ideaId + '/' + item.id : item.id)

function collect(idea: Idea, state: State) {
  const nodes = new Map<string, Branch>()
  const names = new Map(state.users.map((user) => [user.id, user.name]))
  const reviewers = new Map(state.reviews.map((r) => [r.submissionId, r.userId]))
  const claimVersions = new Map(state.claims.map((c) => [c.id, c.version]))
  const latest = new Map<number, Submission>()
  for (const seed of state.ideas) {
    if (seed.draft) continue
    const key = ideaKey(seed.id)
    nodes.set(key, { key, data: seed, parent: null, unavailable: false, children: [], previous: [] })
  }
  for (const work of state.submissions) {
    if (!nodes.has(ideaKey(work.ideaId))) continue
    const key = workKey(work.id)
    nodes.set(key, { key, data: work, parent: null, unavailable: false, children: [], previous: [] })
    if ((latest.get(work.claimId)?.id ?? 0) < work.id) latest.set(work.claimId, work)
  }

  const current = nodes.get(ideaKey(idea.id))
  if (!current) return null

  // If a work was hidden, keep the visible idea as context and explicitly mark the gap.
  for (const node of nodes.values()) {
    const item = node.data
    const base = isWork(item) ? item.ideaId : item.parentId
    if (base === null) continue
    const source = isWork(item) ? item.parentId : item.parentSubmissionId
    const parent = source === null ? undefined : nodes.get(workKey(source))
    if (parent && isWork(parent.data) && parent.data.ideaId === base) {
      node.parent = parent.key
    } else {
      node.parent = nodes.get(ideaKey(base))?.key ?? null
      node.unavailable = source !== null || !node.parent
    }
    if (node.parent) nodes.get(node.parent)?.children.push(node)
  }

  // Group resubmissions only if doing so preserves the exact upstream and downstream links.
  const folded = new Set<string>()
  for (const node of nodes.values()) {
    const work = node.data
    if (!isWork(work) || work.status !== 'changes' || node.children.length) continue
    const last = latest.get(work.claimId)
    if (!last || last.id === work.id || last.parentId !== work.parentId) continue
    nodes.get(workKey(last.id))?.previous.push(work)
    folded.add(node.key)
  }

  const visited = new Set<string>([current.key])
  const trail: Branch[] = []
  let ancestor = current.parent
  while (ancestor && !visited.has(ancestor)) {
    const node = nodes.get(ancestor)
    if (!node) break
    visited.add(ancestor)
    trail.push(node)
    ancestor = node.parent
  }
  trail.reverse()

  // Iterative traversal allows deep forks without deep DOM nesting or a recursive call stack.
  const branches: { node: Branch; depth: number }[] = []
  const stack = [{ node: current, depth: 0 }]
  while (stack.length) {
    const { node, depth } = stack.pop()!
    if (depth) {
      if (visited.has(node.key) || folded.has(node.key)) continue
      visited.add(node.key)
      branches.push({ node, depth })
    }
    node.children.sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt))
    for (const child of node.children) stack.push({ node: child, depth: depth + 1 })
  }
  return { current, trail, branches, names, reviewers, claimVersions, nodes }
}

export function Lineage({ idea, state }: { idea: Idea; state: State }) {
  const tree = useMemo(() => collect(idea, state), [idea, state])
  const [expanded, setExpanded] = useState(false)
  if (!tree || (!tree.trail.length && !tree.branches.length && !tree.current.unavailable)) return null
  const { current, trail, branches, names, reviewers, claimVersions, nodes } = tree
  const shown = expanded ? branches : branches.slice(0, 6)
  function credit(id: number) {
    return names.has(id) ? <a href={'#/user/' + id}>{names.get(id)}</a> : '署名暂不可见'
  }
  function row(node: Branch, depth: number, above = false) {
    const item = node.data
    const work = isWork(item)
    const here = node === current
    const reviewer = work ? reviewers.get(item.id) : undefined
    const version = work ? claimVersions.get(item.claimId) : undefined
    const parent = node.parent ? nodes.get(node.parent) : undefined
    const kind = here
      ? '当前创意'
      : work
        ? item.parentId
          ? '重构'
          : '实现'
        : item.parentId
          ? '衍生创意'
          : '初始创意'
    const Icon = work ? Package : Lightbulb
    const style = { '--level': Math.min(depth, 4) } as CSSProperties
    return (
      <li
        key={node.key}
        data-node={node.key}
        data-depth={depth}
        style={style}
        className={'ln-item' + (above ? ' ln-above' : here ? ' ln-here' : ' ln-child')}
      >
        <span className="ln-dot" aria-hidden="true">
          <Icon size={15} />
        </span>
        <div className="ln-body">
          <div className="ln-title">
            <span className="ln-kind">{kind}</span>
            {here ? (
              <strong aria-current="page">{item.title}</strong>
            ) : (
              <a href={href(item)}>
                {item.title}
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
            {work && <span className={'wf-badge wf-' + item.status}>{statuses[item.status]}</span>}
          </div>
          <div className="ln-notes">
            <span>{credit(work ? item.userId : item.authorId)}</span>
            <span>{work ? '#' + item.id + ' · ' + item.version : 'v' + item.version}</span>
            {version !== undefined && <span>基于创意 v{version}</span>}
            {reviewer !== undefined && <span>{credit(reviewer)} 核验</span>}
            {node.unavailable ? (
              <span>上游内容暂不可见</span>
            ) : parent && isWork(parent.data) ? (
              <span>来自成果 #{parent.data.id}</span>
            ) : depth > 4 && parent ? (
              <span>来自「{parent.data.title}」</span>
            ) : null}
          </div>
          {node.previous.length > 0 && (
            <details className="ln-history">
              <summary>退修记录 · {node.previous.length}</summary>
              {node.previous.map((old) => (
                <a key={old.id} href={href(old)}>
                  #{old.id} · {old.title} · {old.version}
                </a>
              ))}
            </details>
          )}
        </div>
      </li>
    )
  }
  return (
    <section className="panel lineage" aria-label="创意演化">
      <h2>
        <GitFork size={19} aria-hidden="true" />
        创意演化
      </h2>
      <ol className="ln-tree">
        {trail.map((node) => row(node, 0, true))}
        {row(current, 0)}
        {shown.map(({ node, depth }) => row(node, depth))}
      </ol>
      {branches.length > 6 && (
        <button className="ln-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起分支' : '展开其余 ' + (branches.length - 6) + ' 项'}
        </button>
      )}
    </section>
  )
}
