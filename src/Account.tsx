import { useState, useEffect, useRef, type FormEvent } from 'react'
import { X, LogOut, ArrowUpRight } from 'lucide-react'
import { FollowUp } from './FollowUp'
import { Operations } from './Operations'
import { Cards, Works, Metrics, Empty } from './Discover'
import { type PageProps, type AdminData, statuses } from './types'
import { day, request, userName } from './community'

export function Auth({ close, act, toast }: PageProps & { close: () => void }) {
  const [reg, mode] = useState(false),
    [reset, setReset] = useState(false),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    lock(true)
    fail('')
    try {
      await act(reg ? 'register' : 'login', Object.fromEntries(new FormData(e.currentTarget)))
      close()
      toast(reg ? '注册成功，欢迎加入' : '登录成功')
    } catch (err) {
      fail((err as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <dialog ref={dialog} className="auth" onCancel={close} aria-labelledby="auth-title">
      <button className="close" aria-label="关闭" onClick={close}>
        <X />
      </button>
      <img width="43" src="/mark.svg" alt="" />
      <h2 id="auth-title">{reset ? '找回密码' : reg ? '创建账号' : '欢迎回来'}</h2>
      {reset ? (
        <ResetForm
          act={act}
          onDone={() => {
            setReset(false)
            mode(false)
            toast('密码已重置，请用新密码登录')
          }}
        />
      ) : (
      <form onSubmit={submit} className="stack">
        {reg && (
          <label>
            昵称
            <input name="name" required autoComplete="nickname" maxLength={30} />
          </label>
        )}
        <label>
          邮箱
          <input name="email" required type="email" autoComplete="email" />
        </label>
        <label>
          密码
          <input
            name="password"
            required
            type="password"
            minLength={8}
            maxLength={100}
            placeholder="至少 8 位"
            autoComplete={reg ? 'new-password' : 'current-password'}
          />
        </label>
        {error && <span role="alert">{error}</span>}
        <button className="btn primary" disabled={busy}>
          {reg ? '注册并登录' : '登录'}
        </button>
        <button
          className="textLink"
          type="button"
          onClick={() => {
            mode(!reg)
            fail('')
          }}
        >
          {reg ? '已有账号？去登录' : '还没有账号？注册'}
        </button>
        {!reg && (
          <button className="textLink" type="button" onClick={() => setReset(true)}>
            忘记密码
          </button>
        )}
      </form>
      )}
    </dialog>
  )
}
function ResetForm({ act, onDone }: Pick<PageProps, 'act'> & { onDone: () => void }) {
  const [email, setEmail] = useState(''),
    [code, setCode] = useState(''),
    [info, setInfo] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function send() {
    setBusy(true)
    setError('')
    try {
      const r = await act('reset-request', { email })
      setInfo((r.notice || '如果该邮箱可用，验证码已发送') + (r.demoCode ? ' 体验版验证码：' + r.demoCode : ''))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
          await act('reset-password', { email, code, password: new FormData(e.currentTarget).get('password') })
          onDone()
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <label>
        注册邮箱
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <button className="btn outline" type="button" disabled={busy || !email.trim()} onClick={send}>
        获取验证码
      </button>
      {info && <span role="status">{info}</span>}
      <label>
        验证码
        <input required inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
      </label>
      <label>
        新密码
        <input required name="password" type="password" minLength={8} maxLength={100} placeholder="至少 8 位" autoComplete="new-password" />
      </label>
      {error && <span role="alert">{error}</span>}
      <button className="btn primary" disabled={busy}>
        重置密码
      </button>
      <button className="textLink" type="button" onClick={onDone}>
        返回登录
      </button>
    </form>
  )
}
function AccountCenter({ state: s, act, toast }: PageProps) {
  const [info, setInfo] = useState(''),
    [code, setCode] = useState(''),
    [deleteOpen, setDeleteOpen] = useState(false),
    [busy, setBusy] = useState(false)
  const me = s.me
  if (!me) return null
  const unread = s.notifications.filter((n) => !n.readAt).length
  async function sendVerify() {
    try {
      const r = await act('code-verify')
      setInfo((r.notice || '验证码已发送') + (r.demoCode ? ' 体验版验证码：' + r.demoCode : ''))
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <>
      <section className="panel wf-stack" aria-label="通知中心">
        <div className="wf-row">
          <h2>通知中心 <small>未读 {unread}</small></h2>
          {unread > 0 && (
            <button className="textLink" onClick={() => act('notifications-read').then(() => toast('已全部标为已读')).catch((e) => toast(e.message))}>
              全部标为已读
            </button>
          )}
        </div>
        {!s.notifications.length && <p className="muted">还没有通知。有人认领、提交、评论或反馈时会出现在这里。</p>}
        <div className="rows">
          {s.notifications.map((n) => (
            <a
              className="row"
              key={n.id}
              href={n.link}
              onClick={() => {
                if (!n.readAt) void act('notifications-read', { id: n.id }).catch(() => {})
              }}
            >
              <span>
                <b>{n.body}</b>
                <small>{day(n.createdAt)}</small>
              </span>
              <span className="status">{n.readAt ? '已读' : '未读'}</span>
            </a>
          ))}
        </div>
      </section>
      <details className="panel">
        <summary>账号安全与邮箱验证</summary>
        <div className="stack" style={{ marginTop: 14 }}>
          <p className="muted">
            登录邮箱：{me.email} · {me.emailVerified ? '已验证' : '未验证'}
          </p>
          {!me.emailVerified && (
            <>
              <button className="btn outline" type="button" onClick={sendVerify}>
                发送邮箱验证码
              </button>
              {info && <span role="status">{info}</span>}
              <label>
                验证码
                <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
              </label>
              <button
                className="btn primary"
                type="button"
                disabled={!code.trim()}
                onClick={async () => {
                  try {
                    await act('verify-email', { code: code.trim() })
                    setCode('')
                    setInfo('')
                    toast('邮箱已验证')
                  } catch (e) {
                    toast((e as Error).message)
                  }
                }}
              >
                验证邮箱
              </button>
            </>
          )}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const data = Object.fromEntries(new FormData(form))
              try {
                await act('change-password', data)
                form.reset()
                toast('密码已修改，其他设备已退出')
              } catch (err) {
                toast((err as Error).message)
              }
            }}
          >
            <h3>修改密码</h3>
            <label>
              当前密码
              <input required name="current" type="password" autoComplete="current-password" />
            </label>
            <label>
              新密码
              <input required name="password" type="password" minLength={8} maxLength={100} autoComplete="new-password" />
            </label>
            <button className="btn outline">修改密码</button>
          </form>
          <div>
            {!deleteOpen ? (
              <button className="textLink" type="button" onClick={() => setDeleteOpen(true)}>
                注销账号
              </button>
            ) : (
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (busy) return
                  setBusy(true)
                  try {
                    await act('delete-account', Object.fromEntries(new FormData(e.currentTarget)))
                    location.hash = '/'
                    toast('账号已注销')
                  } catch (err) {
                    toast((err as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                <p className="muted">注销后不能登录，昵称会改为「已注销用户」，历史记录保留用于审计。此操作不可撤销。</p>
                <label>
                  输入当前密码确认注销
                  <input required name="password" type="password" autoComplete="current-password" />
                </label>
                <div className="actions">
                  <button className="btn outline" type="button" onClick={() => setDeleteOpen(false)}>
                    取消
                  </button>
                  <button className="btn primary" style={{ background: '#b42318' }} disabled={busy}>
                    确认注销账号
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </details>
    </>
  )
}

export function Profile({ id, ...p }: PageProps & { id: number }) {
  const s = p.state,
    u = s.users.find((u) => u.id === id),
    own = s.me?.id === id
  const [tab, change] = useState('创意'),
    [edit, toggle] = useState(false)
  if (!u) return <Empty title="找不到该用户" />
  const ideas = s.ideas.filter((i) => i.authorId === id && !i.draft),
    drafts = s.ideas.filter((i) => i.authorId === id && i.draft),
    favorites = s.ideas.filter((i) => s.favorites.includes(i.id)),
    claims = s.claims.filter((c) => c.userId === id),
    works = s.submissions.filter((w) => w.userId === id),
    ledger = s.contributions.filter((c) => c.userId === id)
  const items = tab === '收藏' ? favorites : tab === '草稿' ? drafts : ideas
  return (
    <>
      <div className="pageHead">
        <h1>{u.name}</h1>
        {own && (
          <div className="actions">
            <button className="btn outline" onClick={() => toggle(!edit)}>
              {edit ? '取消' : '编辑资料'}
            </button>
            <button
              className="textLink"
              onClick={async () => {
                try {
                  await p.act('logout')
                  location.hash = '/'
                } catch (e) {
                  p.toast((e as Error).message)
                }
              }}
            >
              <LogOut size={16} />
              退出登录
            </button>
          </div>
        )}
      </div>
      {edit && own ? (
        <form
          className="stack panel"
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              await p.act('profile', Object.fromEntries(new FormData(e.currentTarget)))
              toggle(false)
              p.toast('资料已保存')
            } catch (e) {
              p.toast((e as Error).message)
            }
          }}
        >
          <label>
            昵称
            <input required name="name" maxLength={30} defaultValue={u.name} />
          </label>
          <label>
            简介
            <textarea name="bio" maxLength={300} defaultValue={u.bio} />
          </label>
          <button className="btn primary">保存资料</button>
        </form>
      ) : (
        <p className="muted lines">{u.bio || '还没有填写简介'}</p>
      )}
      {own && <p className="muted">我的账号编号 #{u.id}</p>}
      {own && <AccountCenter {...p} />}
      {own && <StandingPanel state={s} act={p.act} toast={p.toast} />}
      {own && <FollowUp state={s} />}
      {own && <AgentPanel state={s} act={p.act} toast={p.toast} />}
      {own && u.admin && !s.publicBeta && (
        <a className="textLink" href="#/admin">
          进入运营后台 <ArrowUpRight size={17} />
        </a>
      )}
      <div className="tabs scroll">
        {['创意', '认领', '成果', '贡献记录', ...(own ? ['收藏', '草稿'] : [])].map((t) => (
          <button aria-pressed={tab === t} key={t} onClick={() => change(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === '认领' || tab === '贡献记录' ? (
        <div className="rows">
          {(tab === '认领' ? claims : ledger).map((c) => (
            <a className="row" href={'#/idea/' + c.ideaId} key={c.id}>
              <span>
                {s.ideas.find((i) => i.id === c.ideaId)?.title} · v{c.version}
                <small>{day(c.createdAt)}</small>
              </span>
              <span>{'action' in c ? c.action : statuses[c.status]}</span>
            </a>
          ))}
          {!(tab === '认领' ? claims : ledger).length && (
            <Empty title={'还没有' + tab} action="浏览创意" href="#/ideas" />
          )}
        </div>
      ) : tab === '成果' ? (
        works.length ? (
          <Works state={s} items={works} />
        ) : (
          <Empty title="还没有提交成果" action="浏览创意" href="#/ideas" />
        )
      ) : items.length ? (
        <Cards {...p} items={items} />
      ) : (
        <Empty title={'暂无' + tab} action="浏览创意" href="#/ideas" />
      )}
    </>
  )
}
const standingLabel: Record<string, string> = {
  new: '新账号（限量试用）',
  trusted: '可信账号（有通过验收的交付）',
  restricted: '受限账号（降权观察）',
  frozen: '已冻结（仅可浏览与申诉）',
}
const appealLabel: Record<string, string> = { open: '待处理', accepted: '已接受', rejected: '已驳回' }

function StandingPanel({ state, act, toast }: Pick<PageProps, 'state' | 'act' | 'toast'>) {
  const me = state.me!
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <section className="panel stack" aria-label="账号状态与申诉">
      <h3>账号状态与规则</h3>
      <p>
        当前：<b>{standingLabel[me.standing || 'new'] || me.standing}</b>
        {state.myBreachCount > 0 && <> · 超时未更新记录 {state.myBreachCount} 次</>}
      </p>
      <p className="muted">
        新账号每日最多发布 2 条、每周 5 条，两次发布至少间隔 4 小时，同时最多 1 个进行中的认领；有通过验收的交付后升级为可信账号（每日 5 / 每周 20 / 并发 3）。认领须填写计划、周期与自测方式，至少每 72 小时更新一次进度，超时自动释放并记一次违约。平台禁止秒抢、批量占坑、未标注的刷单脚本；官方 Agent API 可在下方创建令牌并如实标注。发现异常先限速再人工复核，处理结果可申诉、可恢复。
      </p>
      {state.myAppeals.length > 0 && (
        <ul>
          {state.myAppeals.map((a) => (
            <li key={a.id}>
              申诉 #{a.id} · {appealLabel[a.status] || a.status} · {a.reason}
              {a.resolution && <> · 回复：{a.resolution}</>}
            </li>
          ))}
        </ul>
      )}
      <label>
        申诉理由
        <textarea aria-label="申诉理由" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="对被限速、限权或冻结有异议时，请写清情况和希望复核的记录" />
      </label>
      <button
        className="btn outline"
        disabled={busy}
        onClick={async () => {
          if (busy) return
          setBusy(true)
          try {
            await act('appeal', { reason })
            setReason('')
            toast('申诉已提交，等待运营人工复核')
          } catch (e) {
            toast((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        提交申诉
      </button>
    </section>
  )
}

function AgentPanel({ state, act, toast }: Pick<PageProps, 'state' | 'act' | 'toast'>) {
  const [label, setLabel] = useState('')
  const [scopes, setScopes] = useState<string[]>(['publish', 'claim', 'checkin'])
  const [created, setCreated] = useState<{ label: string; token: string }>()
  const [busy, setBusy] = useState(false)
  const toggle = (scope: string) => setScopes((old) => (old.includes(scope) ? old.filter((s) => s !== scope) : [...old, scope]))
  return (
    <section className="panel stack" aria-label="官方智能体接入">
      <h3>官方 Agent API（智能体代为发布、认领、更新进度）</h3>
      <p className="muted">
        合法自动化请走官方令牌：操作可审计、可限速、可撤销，并自动标注「由智能体代为操作」。每个账号最多 3 个有效令牌、同时最多 2 个自动操作；秒抢、批量占坑仍会被拦截。关键节点（验收、争议、未来付款）必须人工确认。
      </p>
      {state.agentTokens.length > 0 && (
        <ul>
          {state.agentTokens.map((t) => (
            <li key={t.id}>
              #{t.id} {t.label} · 权限 {t.scopes.join('、')} · {t.revokedAt ? '已撤销' : '有效'}
              {t.lastUsedAt ? ' · 最近使用 ' + day(t.lastUsedAt) : ' · 尚未使用'}
              {!t.revokedAt && (
                <button
                  className="textLink"
                  onClick={async () => {
                    try {
                      await act('agent-token-revoke', { id: t.id })
                      toast('令牌已撤销')
                    } catch (e) {
                      toast((e as Error).message)
                    }
                  }}
                >
                  撤销令牌
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="wf-row">
        <label>
          令牌名称
          <input aria-label="令牌名称" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例如：我的发布助手" />
        </label>
      </div>
      <div className="wf-row">
        {[
          ['publish', '允许发布'],
          ['claim', '允许认领'],
          ['checkin', '允许更新进度'],
        ].map(([value, text]) => (
          <label key={value}>
            <input type="checkbox" checked={scopes.includes(value)} onChange={() => toggle(value)} /> {text}
          </label>
        ))}
      </div>
      <button
        className="btn outline"
        disabled={busy}
        onClick={async () => {
          if (busy) return
          setBusy(true)
          try {
            const result = await act('agent-token', { label, scopes })
            if (result.token) setCreated({ label: result.label || label, token: result.token })
            setLabel('')
            toast('已创建官方 Agent 令牌，明文只显示这一次')
          } catch (e) {
            toast((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        创建令牌
      </button>
      {created && (
        <p role="status" className="wf-policy">
          「{created.label}」令牌（只显示一次，请妥善保存）：<br />
          <code>{created.token}</code>
          <br />
          调用方式见项目文档 docs/AGENT_API.md：Authorization: Bearer 令牌；接口为 /api/agent/idea、/api/agent/claim、/api/agent/claim-checkin。
        </p>
      )}
    </section>
  )
}

export function Admin(p: PageProps) {
  const [data, update] = useState<AdminData>(),
    [tab, select] = useState('举报'),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    request<AdminData>('admin')
      .then((d) => active && update(d))
      .catch((e) => fail(e.message))
    return () => {
      active = false
    }
  }, [p.state])
  function btn(action: string, id: number, value: boolean, label: string) {
    return (
      <button
        className="btn outline"
        onClick={async () => {
          try {
            await p.act('admin', { action, id, value })
            p.toast('已更新')
          } catch (e) {
            p.toast((e as Error).message)
          }
        }}
      >
        {label}
      </button>
    )
  }
  function targetLink(kind: string, id: number) {
    const work = kind === 'submission' ? data?.submissions.find((w) => w.id === id) : undefined
    const idea = data?.ideas.find((i) => i.id === (work?.ideaId ?? id))
    const title = (work ? '成果' : '创意') + ' #' + id + ' ' + (work?.title ?? idea?.title ?? '')
    return !idea || idea.hidden || work?.hidden ? (
      <span>{title}（已隐藏）</span>
    ) : (
      <a className="textLink" href={'#/idea/' + idea.id + (work ? '/' + work.id : '')}>
        {title} ↗
      </a>
    )
  }
  if (error) return <p role="alert">{error}</p>
  if (!data) return <p>正在读取运营记录…</p>
  return (
    <>
      <h1 className="gap">运营后台</h1>
      <Metrics state={p.state} />
      <Operations state={p.state} />
      <div className="tabs scroll">
        {['举报', '创意', '成果', '附件', '用户', '风险', '申诉', '令牌', '审计'].map((t) => (
          <button aria-pressed={tab === t} key={t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="rows admin">
        {['附件', '风险', '申诉', '令牌'].includes(tab) ? (
          <OpsExtra tab={tab} data={data} act={p.act} toast={p.toast} />
        ) : tab === '举报'
          ? data.reports.map((r) => (
              <div className="row" key={r.id}>
                <span>
                  {targetLink(r.kind, r.targetId)}
                  <br />
                  【{r.category || '其他'}】
                  {r.reason}
                  <small>
                    举报人 {userName(p.state, r.userId)} #{r.userId}
                  </small>
                </span>
                {btn('closeReport', r.id, !r.closed, r.closed ? '重新打开' : '标为已处理')}
              </div>
            ))
          : tab === '用户'
              ? data.users.map((u) => (
                <div className="row" key={u.id}>
                  <span>
                    #{u.id} {u.name} <small>账号权限：{standingLabel[u.standing] || u.standing}{u.disabled ? ' · 已停用' : ''}</small>
                  </span>
                  {u.admin ? (
                    '管理员'
                  ) : (
                    <span className="wf-row">
                      {u.standing !== 'restricted' && (
                        <button className="btn outline" onClick={() => p.act('admin', { action: 'setStanding', id: u.id, standing: 'restricted' }).then(() => p.toast('已设为受限账号')).catch((e) => p.toast(e.message))}>
                          限权
                        </button>
                      )}
                      {u.standing !== 'frozen' && (
                        <button className="btn outline" onClick={() => p.act('admin', { action: 'setStanding', id: u.id, standing: 'frozen' }).then(() => p.toast('账号已冻结')).catch((e) => p.toast(e.message))}>
                          冻结
                        </button>
                      )}
                      {u.standing !== 'new' && (
                        <button className="btn outline" onClick={() => p.act('admin', { action: 'setStanding', id: u.id, standing: 'new' }).then(() => p.toast('已恢复为新账号额度')).catch((e) => p.toast(e.message))}>
                          恢复正常
                        </button>
                      )}
                      {btn('disableUser', u.id, !u.disabled, u.disabled ? '恢复账号' : '停用账号')}
                    </span>
                  )}
                </div>
              ))
            : tab === '审计'
              ? data.logs.map((l) => (
                  <div className="row" key={l.id}>
                    <span>
                      {l.action}
                      <small>
                        #{l.userId} · {new Date(l.createdAt).toLocaleString('zh-CN')}
                      </small>
                    </span>
                  </div>
                ))
              : tab === '创意'
                ? data.ideas.map((i) => (
                    <div className="row" key={i.id}>
                      <span>{targetLink('idea', i.id)}</span>
                      {!i.hidden && btn('feature', i.id, !i.featured, i.featured ? '取消精选' : '精选 7 天')}
                      {btn('hideIdea', i.id, !i.hidden, i.hidden ? '恢复' : '隐藏')}
                    </div>
                  ))
                : data.submissions.map((w) => (
                    <div className="row" key={w.id}>
                      <span>{targetLink('submission', w.id)}</span>
                      {btn('hideSubmission', w.id, !w.hidden, w.hidden ? '恢复' : '隐藏')}
                    </div>
                  ))}
      </div>
    </>
  )
}

function OpsExtra({
  tab,
  data,
  act,
  toast,
}: Pick<PageProps, 'act' | 'toast'> & { tab: string; data: AdminData }) {
  if (tab === '附件') {
    return data.artifacts.length ? (
      <>
        {data.artifacts.map((a) => (
          <div className="row" key={a.id}>
            <span>
              #{a.id} {a.filename} · {a.scope === 'idea' ? '创意材料' : '交付附件'} · 上传者 #{a.ownerId}
              {a.ideaId ? <> · 创意 #{a.ideaId}</> : ' · 待绑定'}
              {a.submissionId ? <> · 成果 #{a.submissionId}</> : ''}
              <small>
                {Math.max(1, Math.round(a.size / 1024))} KB · {a.visibility === 'public' ? '公开' : '受保护'} · SHA-256 {a.sha256.slice(0, 16)}…
              </small>
            </span>
            <a className="textLink" href={'/api/artifact/' + a.id} target="_blank" rel="noopener noreferrer">
              查看 / 下载附件 ↗
            </a>
          </div>
        ))}
      </>
    ) : (
      <p className="muted">还没有附件。</p>
    )
  }
  if (tab === '风险') {
    return data.riskEvents.length ? (
      <>
        {data.riskEvents.map((r) => (
          <div className="row" key={r.id}>
            <span>
              #{r.id} {r.userName || (r.userId ? '用户 #' + r.userId : '系统')} · {r.type}
              <br />
              {r.detail}
              <small>
                {new Date(r.createdAt).toLocaleString('zh-CN')} · 来源标识 {r.sourceKey || '无'} · UA {r.userAgent || '无'}
              </small>
            </span>
          </div>
        ))}
      </>
    ) : (
      <p className="muted">还没有异常行为记录。</p>
    )
  }
  if (tab === '申诉') {
    return data.appeals.length ? (
      <>
        {data.appeals.map((a) => (
          <div className="row" key={a.id}>
            <span>
              申诉 #{a.id} · {a.userName} #{a.userId} · {standingLabel[a.standing || 'new'] || a.standing} · {appealLabel[a.status]}
              <br />
              {a.reason}
              <small>
                {new Date(a.createdAt).toLocaleString('zh-CN')}
                {a.resolution ? ' · 回复：' + a.resolution : ''}
              </small>
            </span>
            {a.status === 'open' && (
              <span className="wf-row">
                <button
                  className="btn outline"
                  onClick={() => act('admin', { action: 'resolveAppeal', id: a.id, value: true, resolution: '人工复核通过，恢复为新账号额度' }).then(() => toast('已接受申诉并恢复账号')).catch((e) => toast(e.message))}
                >
                  接受并恢复
                </button>
                <button
                  className="btn outline"
                  onClick={() => act('admin', { action: 'resolveAppeal', id: a.id, value: false, resolution: '人工复核后维持原处理' }).then(() => toast('已驳回申诉')).catch((e) => toast(e.message))}
                >
                  驳回
                </button>
              </span>
            )}
          </div>
        ))}
      </>
    ) : (
      <p className="muted">还没有申诉。</p>
    )
  }
  return data.agentTokens.length ? (
    <>
      {data.agentTokens.map((t) => (
        <div className="row" key={t.id}>
          <span>
            令牌 #{t.id} {t.label} · {t.userName} #{t.userId} · 权限 {t.scopes.join('、')}
            <small>
              {t.revokedAt ? '已撤销 ' + new Date(t.revokedAt).toLocaleString('zh-CN') : '有效'} · 最近使用 {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString('zh-CN') : '从未'}
            </small>
          </span>
        </div>
      ))}
    </>
  ) : (
    <p className="muted">还没有官方智能体令牌。</p>
  )
}
