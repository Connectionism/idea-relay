import { useEffect, useMemo, useState } from 'react'
import { activity, stages, type Stage } from './discovery'
import './discover.css'
import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  Bookmark,
  Search,
  Box,
  UsersRound,
  CheckCircle2,
  Lightbulb,
} from 'lucide-react'
import { categories, statuses, type PageProps, type State, type Idea, type Submission } from './types'
import { byTime, published, templates, userName, day } from './community'

export function Empty({
  title,
  action = '发布创意',
  href = '#/new',
}: {
  title: string
  action?: string
  href?: string
}) {
  return (
    <div className="empty">
      <Lightbulb />
      <p>{title}</p>
      <a className="textLink" href={href}>
        {action} <ArrowRight size={16} />
      </a>
    </div>
  )
}
export function Metrics({ state: s }: { state: State }) {
  const m = s.metrics
  return (
    <div className="metrics">
      {[
        ['创意种子', m.ideas],
        ['本周独立核验重构', m.weeklyVib],
        ['提交成果', m.submissions],
        ['作者自做', m.self],
        ['独立核验覆盖创意', m.verifiedSeeds],
        ['累计独立核验重构', m.vib],
      ].map(([name, n]) => (
        <div key={name}>
          <strong>{n}</strong>
          {name}
        </div>
      ))}
    </div>
  )
}
function Section({ title, link, label = '查看全部' }: { title: string; link: string; label?: string }) {
  return (
    <div className="section">
      <h2>
        <span className="spark" aria-hidden="true" />
        {title}
      </h2>
      <a href={link}>
        {label} <ArrowRight size={18} />
      </a>
    </div>
  )
}
export function Templates({ subset = [0, 1, 2] }: { subset?: number[] }) {
  return (
    <div className="cards">
      {subset.map((k) => {
        const t = templates[k]
        return (
          <a key={k} className="card sample" href={'#/sample/' + k}>
            <div className={'art art' + k}>
              <span>示例</span>
            </div>
            <div className="cardBody">
              <div className="kicker">
                {t.category}
                <ArrowUpRight size={20} />
              </div>
              <h3>{t.title}</h3>
              <p>{t.summary}</p>
            </div>
          </a>
        )
      })}
    </div>
  )
}
export function Example({ index }: { index: number }) {
  const t = templates[index]
  if (!t) return <Empty title="示例不存在" />
  return (
    <article className="narrow panel example">
      <p className="eyebrow">{t.category} · 创意示例</p>
      <h1>{t.title}</h1>
      <p>{t.summary}</p>
      <h3>想解决的问题</h3>
      <p>{t.problem}</p>
      <h3>设想</h3>
      <p>{t.description}</p>
      <h3>验收标准</h3>
      <p className="lines">{Array.isArray(t.criteria) ? t.criteria.map((c) => c.expected).join('\n') : t.criteria}</p>
      <p className="hint">这是写作模板，不计入社区数据。你可以改写后发起自己的创意，发布前请填写许可说明。</p>
      <a className="btn primary" href={'#/template/' + index}>
        使用这个模板 <ArrowRight size={18} />
      </a>
    </article>
  )
}
export function Cards({ items, ...p }: PageProps & { items: Idea[] }) {
  const { state: s } = p
  const index = useMemo(() => activity(s), [s])
  return (
    <div className="cards">
      {items.map((i) => {
        const saved = s.favorites.includes(i.id),
          { claims, works, stages: tags } = index.get(i.id)!
        return (
          <article className="card cardBody real" key={i.id}>
            <div className="kicker">
              <span>{i.category}</span>
              {i.kind === 'help' && <span>半成品求助</span>}
              {i.teamWork && <span>团队作品</span>}
              {s.users.find((u) => u.id === i.authorId)?.sandbox && <span className="stage">测试数据</span>}
              {i.draft
                ? '草稿'
                : Array.from(tags).map((key) => (
                    <span className={'stage ' + key} key={key}>
                      {stages[key]}
                    </span>
                  ))}
              {!i.draft && (
                <button
                  aria-label={saved ? '取消收藏' : '收藏'}
                  aria-pressed={saved}
                  onClick={() =>
                    s.me ? p.act('favorite', { ideaId: i.id }).catch((e) => p.toast(e.message)) : p.login()
                  }
                >
                  <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
                </button>
              )}
            </div>
            <h3>
              <a href={'#/' + (i.draft ? 'edit' : 'idea') + '/' + i.id}>{i.title}</a>
            </h3>
            {i.title !== i.summary && <p>{i.summary || '继续编辑草稿'}</p>}
            {(i.progress || i.helpNeeded) && (
              <div className="relay-brief">
                {i.progress && <div><b>进度</b>{i.progress}</div>}
                {i.helpNeeded && <div><b>求助</b>{i.helpNeeded}</div>}
              </div>
            )}
            <div className="tags">
              {i.tags.map((t) => (
                <a key={t} href={'#/ideas/tag/' + encodeURIComponent(t)}>
                  #{t}
                </a>
              ))}
            </div>
            <div className="meta">
              <a href={'#/user/' + i.authorId}>{userName(s, i.authorId)}</a>
              <UsersRound size={15} />
              {claims} 认领
              <Box size={15} />
              {works} 成果
            </div>
          </article>
        )
      })}
    </div>
  )
}
export function Works({ state: s, items }: { state: State; items: Submission[] }) {
  return (
    <div className="rows">
      {items.map((w) => (
        <a className="row" href={'#/idea/' + w.ideaId + '/' + w.id} key={w.id}>
          <span>
            <b>
              {w.teamWork && '团队作品 · '}
              {(s.users.find((u) => u.id === w.userId)?.sandbox || s.users.find((u) => u.id === s.ideas.find((i) => i.id === w.ideaId)?.authorId)?.sandbox) && '测试数据 · '}
              {w.title} · {w.version}
            </b>
            <small>
              {s.ideas.find((i) => i.id === w.ideaId)?.title}　/　{userName(s, w.userId)}　/　
              {day(w.createdAt)}
            </small>
          </span>
          <span className={'status ' + w.status}>
            {w.status === 'approved' && <CheckCircle2 size={15} />}
            {statuses[w.status]}
          </span>
          <ArrowUpRight size={18} />
        </a>
      ))}
    </div>
  )
}
export function Home(p: PageProps) {
  const s = p.state,
    all = published(s),
    featured = all.filter((i) => i.featured).slice(0, 3),
    latest = s.submissions.slice().sort(byTime).slice(0, 4)
  return (
    <>
      <section className="hero">
        <div>
          <h1>
            让好点子第一次
            <br />
            被
            <em>
              认真做完
              <svg viewBox="0 0 160 15" aria-hidden="true">
                <path d="M3 12Q62 -2 156 6Q69 5 3 14Z" />
              </svg>
            </em>
            的地方
          </h1>
          <p>AI 做到一半，剩下的一起完成。写下卡住的地方，或认领一个你能解决的问题。</p>
          <div className="actions">
            <a className="btn primary" href="#/ideas">
              探索创意 <ArrowRight size={19} />
            </a>
            <a className="btn outline" href="#/start">
              <Plus size={19} />
              从一句话开始
            </a>
          </div>
        </div>
        <img src="/relay.webp" alt="两只手传递一颗灵感火花" width="1774" height="887" />
      </section>
      {!!featured.length && (
        <>
          <Section title="本周精选" link="#/ideas" label="前往创意广场" />
          <Cards {...p} items={featured} />
        </>
      )}
      {!!all.length && (
        <>
          <Section title="最新创意" link="#/ideas" />
          <Cards {...p} items={all.slice(0, 3)} />
        </>
      )}
      {!all.length && (
        <>
          <Section title="创意示例" link="#/ideas" label="前往创意广场" />
          <Templates />
          <section className="first-relay">
            <div>
              <h3>这里还没有公开创意</h3>
              <p>
                选一份示例改写，或用一句话发起第一棒。有人提交成果后，你可以对照验收标准核验，邀请下一位创作者继续改进。
              </p>
            </div>
            <a className="btn primary" href="#/start">
              发起第一棒
            </a>
          </section>
        </>
      )}
      {!!latest.length && (
        <>
          <Section title="最新成果" link="#/gallery" />
          <Works state={s} items={latest} />
        </>
      )}
      {!!all.length && !latest.length && (
        <section className="first-relay">
          <div>
            <h3>第一份成果，等你来实现</h3>
            <p>进入广场查看验收标准，找到你愿意接手的想法。已有实现者的创意也能认领。</p>
          </div>
          <a className="btn primary" href="#/ideas">
            去接力
          </a>
        </section>
      )}
      {!!all.length && (
        <>
          <Section title="创意示例" link="#/start" label="分步写创意" />
          <Templates />
        </>
      )}
      <Section
        title={s.publicBeta || s.trial ? '体验区数据' : '社区足迹'}
        link="#/guide"
        label="了解核验规则"
      />
      <Metrics state={s} />
    </>
  )
}
export function Discover({
  gallery = false,
  focus,
  ...p
}: PageProps & { gallery?: boolean; focus?: boolean }) {
  const s = p.state,
    all = published(s)
  const previous = history.state?.discover
  const initial = (key: string): string => (previous?.hash === location.hash ? previous[key] || '' : '')
  const [q, query] = useState(() => initial('q')),
    [cat, category] = useState(() => initial('cat')),
    [tag, setTag] = useState(() => {
      if (previous?.hash === location.hash) return initial('tag')
      const segment = location.hash.split('/')
      if (!gallery && segment[2] === 'tag')
        try {
          return decodeURIComponent(segment[3] || '')
        } catch {}
      return ''
    }),
    [sort, order] = useState(() => initial('sort')),
    [status, filter] = useState(() => initial('status')),
    [seed, choose] = useState(() => initial('seed')),
    [author, select] = useState(() => initial('author'))
  useEffect(() => {
    const discover = { hash: location.hash, q, cat, tag, sort, status, seed, author }
    history.replaceState({ ...history.state, discover }, '')
  }, [q, cat, tag, sort, status, seed, author])
  function clear() {
    query('')
    category('')
    setTag('')
    order('')
    filter('')
    choose('')
    select('')
  }
  const index = useMemo(() => activity(s), [s])
  const match = (t: string) => t.toLowerCase().includes(q.toLowerCase().trim())
  const filtered = all.filter(
    (i) => (!cat || i.category === cat) && (!tag || i.tags.includes(tag)) && (!seed || i.id === +seed),
  )
  const matched = filtered.filter((i) =>
    match([i.title, i.summary, i.description, i.progress, i.helpNeeded, i.outcome, i.tags, userName(s, i.authorId)].join(' ')),
  )
  const ideas = matched.filter((i) => !status || index.get(i.id)?.stages.has(status as Stage))
  const heat = (i: Idea) => {
    const n = index.get(i.id)!
    return n.claims + n.works
  }
  if (sort === 'hot') ideas.sort((a, b) => heat(b) - heat(a))
  const works = s.submissions
    .filter(
      (w) =>
        filtered.some(
          (i) =>
            i.id === w.ideaId && match([w.title, w.description, i.title, userName(s, w.userId)].join(' ')),
        ) &&
        (!author || +author === w.userId) &&
        (!status || w.status === status),
    )
    .sort(byTime)
  if (sort === 'old') works.reverse()
  const examples = templates.flatMap((i, k) =>
    (!cat || cat === i.category) &&
    !status &&
    (!tag || i.tags.includes(tag)) &&
    match([i.title, i.summary, i.tags].join(' '))
      ? [k]
      : [],
  )
  return (
    <>
      <div className="pageHead">
        <h1>{gallery ? '成果展厅' : '创意广场'}</h1>
        <a className="btn primary" href={s.me ? '#/new' : '#/start'}>
          <Plus size={17} />
          发布创意
        </a>
      </div>
      <div className="search">
        <Search />
        <input
          type="search"
          autoFocus={focus}
          aria-label="搜索"
          placeholder={gallery ? '搜索成果、创意或实现者' : '搜索创意、标签或发起人'}
          value={q}
          onChange={(e) => query(e.target.value)}
        />
      </div>
      {!gallery && (
        <div className="browse-stages" role="group" aria-label="按接力进度筛选">
          {(['', ...Object.keys(stages)] as (Stage | '')[]).map((key) => {
            const label = key ? stages[key] : '全部'
            const count = key
              ? matched.filter((i) => index.get(i.id)?.stages.has(key)).length
              : matched.length
            return (
              <button aria-pressed={status === key} key={key} onClick={() => filter(key)}>
                {label}
                <small>{count}</small>
              </button>
            )
          })}
        </div>
      )}
      <div className="tabs scroll" aria-label="分类">
        {['', ...categories].map((c) => (
          <button key={c} aria-pressed={c === cat} onClick={() => category(c)}>
            {c || '全部'}
          </button>
        ))}
      </div>
      <div className="filters">
        {gallery ? (
          <>
            <select aria-label="按创意" value={seed} onChange={(e) => choose(e.target.value)}>
              <option value="">全部创意</option>
              {all.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
            </select>
            <select aria-label="按实现者" value={author} onChange={(e) => select(e.target.value)}>
              <option value="">全部实现者</option>
              {s.users
                .filter((u) => s.submissions.some((w) => w.userId === u.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </>
        ) : (
          <select aria-label="按标签" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">全部标签</option>
            {Array.from(new Set([...all, ...templates].flatMap((i) => i.tags))).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
        {gallery && (
          <select aria-label="按状态" value={status} onChange={(e) => filter(e.target.value)}>
            <option value="">全部状态</option>
            {(['pending', 'changes', 'approved'] as const).map((k) => (
              <option key={k} value={k}>
                {statuses[k]}
              </option>
            ))}
          </select>
        )}
        <select aria-label="排序" value={sort} onChange={(e) => order(e.target.value)}>
          <option value="">最新发布</option>
          {gallery ? <option value="old">最早发布</option> : <option value="hot">热度优先</option>}
        </select>
      </div>
      <div className="browse-results">
        <span aria-live="polite">
          {gallery ? works.length + ' 份成果' : ideas.length + ' 条社区创意'}
          {status && !gallery ? ' · ' + stages[status as Stage] : ''}
          {cat ? ' · ' + cat : ''}
        </span>
        {!!(q || cat || tag || sort || status || seed || author) && <button onClick={clear}>清除筛选</button>}
      </div>
      {gallery ? (
        works.length ? (
          <Works state={s} items={works} />
        ) : (
          <Empty title="暂无符合条件的成果" href="#/ideas" action="浏览创意" />
        )
      ) : (
        <>
          {ideas.length ? (
            <Cards {...p} items={ideas} />
          ) : (
            <div className="hint">
              {all.length ? '没有符合这些条件的创意。' : '还没有公开创意。示例可以改写，不计入社区数据。'}{' '}
              <a className="textLink" href="#/start">
                从一句话开始
              </a>
            </div>
          )}
          {!!examples.length && (
            <>
              <h2 className="gap">创意示例</h2>
              <Templates subset={examples} />
            </>
          )}
        </>
      )}
    </>
  )
}
