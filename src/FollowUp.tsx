import type { State } from './types'
import { ArrowUpRight } from 'lucide-react'
import { day, userName } from './community'
import { followUps } from './todos'

export function FollowUp({ state: s }: { state: State }) {
  const { todo, waiting, authored } = followUps(s)
  if (!todo.length && !waiting.length) return null
  return (
    <>
      {todo.length > 0 && (
        <section className="followup" aria-label="待我处理">
          <h2>
            待我处理 <small>{todo.length}</small>
          </h2>
          <div className="rows">
            {todo.map((w) => (
              <a className="row" key={w.id} href={'#/idea/' + w.ideaId + '/' + w.id}>
                <span>
                  <b>
                    {w.title} · {w.version}
                  </b>
                  <small>
                    {w.assignedToMe && '指派给我 · '}
                    {w.status === 'pending'
                      ? userName(s, w.userId) + ' 提交于 ' + day(w.createdAt)
                      : '查看验收意见后重新提交'}
                  </small>
                </span>
                <span className="status">{w.status === 'pending' ? '去验收' : '去修改'}</span>
                <ArrowUpRight size={17} />
              </a>
            ))}
          </div>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="followup" aria-label="等待他人验收">
          <h2>
            等待他人验收 <small>{waiting.length}</small>
          </h2>
          {waiting.some((w) => authored.has(w.ideaId)) && (
            <p className="muted">
              自己发起的创意，自己实现的成果不能自己验收，也不计入独立核验；需要由管理员或经运营指派的核验者验收。联系运营时提供成果编号，方便核对处理。
            </p>
          )}
          <div className="rows">
            {waiting.map((w) => (
              <a className="row" key={w.id} href={'#/idea/' + w.ideaId + '/' + w.id}>
                <span>
                  <b>
                    {w.title} · {w.version}
                  </b>
                  <small>
                    成果 #{w.id} · {day(w.createdAt)} 提交
                  </small>
                </span>
                <span className="status">{authored.has(w.ideaId) ? '作者自做' : '待验收'}</span>
                <ArrowUpRight size={17} />
              </a>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
