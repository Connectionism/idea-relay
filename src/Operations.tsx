import type { State } from './types'
import { conversion } from './conversion'
import './operations.css'

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })

function Queue({
  title,
  items,
}: {
  title: string
  items: { id: number; title: string; createdAt: string; ideaId?: number }[]
}) {
  if (!items.length) return <p>{title} · 0</p>
  return (
    <details>
      <summary>
        {title} · {items.length}
      </summary>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={'#/idea/' + (item.ideaId ? item.ideaId + '/' + item.id : item.id)}>
              <span>{item.title} ↗</span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString('zh-CN')}</time>
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function Operations({ state }: { state: State }) {
  if (state.publicBeta || !state.me?.admin) return null
  const data = conversion(state)
  const metrics = [
    { title: '认领率', rate: data.claim, detail: '已有人认领的创意 / 已发布创意' },
    { title: '提交率', rate: data.submit, detail: '提交过成果的认领 / 有效认领' },
    { title: '验收通过率', rate: data.pass, detail: '验收通过次数 / 已验收次数' },
    { title: '成果复用率', rate: data.reuse, detail: '被复用的通过成果 / 全部通过成果' },
  ]
  return (
    <section className="operations panel" aria-labelledby="ops-title">
      <h2 id="ops-title">协作转化{state.trial && ' · 体验数据'}</h2>
      <dl>
        {metrics.map(({ title, rate, detail }) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              <strong>{rate.value === null ? '暂无样本' : percent.format(rate.value)}</strong>
              <span>
                {rate.count} / {rate.total}
              </span>
            </dd>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      <p className="muted">
        仅统计当前可见的已发布内容，含作者自建。认领和提交率排除已取消的认领，重交只计一次。
        验收按次统计，含退修，不含待验收。通过验收的成果被新创意或其他通过验收的成果引用，即计一次复用。
      </p>
      <div className="ops-queues">
        <Queue title="待验收成果" items={data.pending} />
        <Queue title="发布满 7 天且当前无人认领" items={data.unclaimed} />
      </div>
    </section>
  )
}
