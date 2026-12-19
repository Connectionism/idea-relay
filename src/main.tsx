import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Plus, Search, Menu, X, ArrowRight } from 'lucide-react'
import type { State, PageProps } from './types'
import { brand, request, templates } from './community'
import { Home, Discover, Example, Empty } from './Discover'
import { Admin, Auth, Profile } from './Account'
import { Editor, Detail } from './Workflow'
import './base.css'
import { Start } from './Start'
import { todoCount } from './todos'

function Guide({ publicBeta = false }: { publicBeta?: boolean }) {
  return (
    <article className="narrow panel example">
      <p className="eyebrow">{brand.english} / 参与指南</p>
      <h1>从一个想法开始</h1>
      <p>
        第一次来，先分清两件事：<b>验收</b>是发起人对照验收标准检查成果；<b>独立核验</b>是独立于发起人和实现者的核验者复现后给出结论，只有独立核验通过才计入独立指标。下面按一次接力的顺序说明。
      </p>
      <h3>01　发起创意</h3>
      <a className="textLink" href="#/start">
        从一句话开始
      </a>
      <p>
        写清你想解决什么问题、希望看到什么效果，再把验收方法写成一条条可以检查的验收条件：每项写清输入、预期输出、判定方法、容忍范围和所需证据。没想好可以先存草稿，也可以从广场的示例开始改写。
      </p>
      <p>
        发布时要选分类和使用许可。新发布的许可四选一：CC-BY-4.0（署名共享）、MIT（宽松开源）、Apache-2.0（专利授权）、AGPL-3.0（网络开源）。如果是半成品求助，还要写明当前进度、具体卡在哪里，并附上半成品材料的链接。
      </p>
      <h3>02　认领接力</h3>
      <p>
        挑一个感兴趣的创意，先读完验收标准和许可再认领。多人可以认领同一个创意、各自实现；认领不代表独占，也不会转移知识产权。实现时按认领时的版本和验收标准来做。
      </p>
      <h3>03　提交与验收</h3>
      <p>
        完成后提交成果：写清版本、实现说明和复现步骤，并按认领时的验收标准，逐项填写实际结果和证据。提交后由发起人验收；需要修改的会写明意见，实现者可以改完重新提交。实现者不能给自己的成果下结论；发起人自己实现的成果，需要由管理员或经指派的核验者来给出结论。
      </p>
      <p>
        发起人验收通过，这份成果就完成了交付，可以继续用它衍生新作品；但发起人验收不计入独立核验。
      </p>
      <h3>04　独立核验</h3>
      <p>
        独立核验比发起人验收更严格：核验者必须独立于发起人和实现者，经单次指派并实际复现成果后给出结论，才计入独立指标（VIB，页面上的“独立核验重构”）。管理员按同样的独立标准参与核验。发起人验收可以让交付完成，但只有独立核验通过才算数。
      </p>
      <p>
        想让待验收的成果再做独立核验，需要由发起人在待验收成果页点「申请独立核验」，写明希望重点复现什么。目前不是自助抢单：运营会人工审核核验者的资格和利益冲突，再决定是否指派。
      </p>
      <p>
        指派只对这一次提交有效；被指派者如果认领了同一个创意，或提交过该创意的成果，就会失去资格。发起人自己实现的成果不能申请，也不计入独立核验。
      </p>
      <h3>05　在已有成果上继续创作</h3>
      <p>
        在通过验收的成果下发起衍生创意或再创作时，请保留上游来源和贡献者；动手前也请确认原作者许可，公开展示不代表放弃权利。
      </p>
      <h3>社区如何计数</h3>
      <p>
        只有独立核验通过的成果才计入 VIB（页面上的“独立核验重构”），发起人验收通过不算。一周从北京时间周一零点开始，按创意和实现者去重：同一个创意、同一个实现者，一周内只计一次。
      </p>
      <p>
        统计会排除原作者、管理员、停用账号，以及被标记为团队或测试的账号。账号不同不等于身份独立，正式验证还需要人工确认团队关系和实际使用情况。
      </p>
      <h3>第一次来怎么参与</h3>
      <p>
        先逛创意广场和成果展厅，不用登录也能看；想接力就注册登录后认领创意，按验收标准做出成果并提交；有好点子就点「发布创意」，或从一句话开始。
      </p>
      {publicBeta && (
        <p>
          公开体验版不发真实邮件：注册无需验证邮箱，之后验证邮箱或找回密码时，验证码会直接显示在页面上。请使用测试邮箱和专用密码，体验数据不计入正式统计。
        </p>
      )}
      <a className="btn primary" href="#/ideas">
        探索创意 <ArrowRight size={18} />
      </a>
    </article>
  )
}
function App() {
  const [s, set] = useState<State>(),
    [hash, route] = useState(location.hash),
    [auth, open] = useState(false),
    [menu, toggle] = useState(false),
    [error, fail] = useState(''),
    [msg, say] = useState('')
  const timer = useRef<number>(0),
    latest = useRef(0)
  function toast(m: string) {
    say(m)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => say(''), 3500)
  }
  async function refresh() {
    const n = ++latest.current
    try {
      const data = await request<State>('state')
      if (n === latest.current) {
        set(data)
        fail('')
      }
    } catch {
      if (n === latest.current) fail('暂时无法连接社区，请检查网络或稍后重试。')
    }
  }
  const [page, id, sub] = hash.split('/').slice(1),
    privatePage = ['new', 'edit', 'fork', 'template', 'me', 'admin'].includes(page)
  useEffect(() => {
    document.title = brand.name + ' · ' + brand.english
    function navigate() {
      route(location.hash)
      toggle(false)
      open(false)
      window.scrollTo(0, 0)
      void refresh()
    }
    const focus = () => void refresh()
    void refresh()
    window.addEventListener('hashchange', navigate)
    window.addEventListener('focus', focus)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('focus', focus)
    }
  }, [])
  useEffect(() => {
    // Prompt on entering a private route, never while leaving it on sign-out.
    if (s && !s.me && privatePage && location.hash === hash) open(true)
  }, [hash, !!s])
  if (!s)
    return (
      <div className="empty">
        {error ? (
          <>
            <p>{error}</p>
            <button className="btn" onClick={refresh}>
              重试
            </button>
          </>
        ) : (
          '正在加载…'
        )}
      </div>
    )
  const p: PageProps = {
    state: s,
    login: () => open(true),
    toast,
    refresh,
    act: async (path, body = {}) => {
      try {
        const result = await request<{ id?: number; notice?: string; demoCode?: string }>(path, body)
        await refresh()
        return result
      } catch (e) {
        if ((e as Error).message.includes('登录')) {
          await refresh()
          open(true)
        }
        throw e
      }
    },
  }
  const me = s.me,
    myTurn = todoCount(s),
    unread = s.notifications.filter((n) => !n.readAt).length,
    idea = s.ideas.find((i) => i.id === +id)
  function render() {
    if (!me && privatePage)
      return (
        <div className="empty">
          <p>登录后继续参与接力</p>
          <button onClick={p.login} className="btn primary">
            登录或注册
          </button>
        </div>
      )
    switch (page) {
      case undefined:
      case '':
        return <Home {...p} />
      case 'ideas':
      case 'search':
      case 'gallery':
        return <Discover {...p} gallery={page === 'gallery'} focus={page === 'search'} />
      case 'guide':
        return <Guide publicBeta={p.state.publicBeta} />
      case 'sample':
        return <Example index={+id} />
      case 'user':
      case 'me':
        return <Profile {...p} id={page === 'me' ? me!.id : +id} />
      case 'idea':
        if (idea && !idea.draft) return <Detail {...p} idea={idea} focusId={Number(sub)} />
        break
      case 'start':
        return <Start {...p} />
      case 'new':
        return <Editor {...p} />
      case 'edit':
        if (idea && idea.authorId === me?.id) return <Editor {...p} idea={idea} />
        break
      case 'template':
        if (templates[+id]) return <Editor {...p} template={templates[+id]} />
        break
      case 'fork':
        if (idea && !idea.draft)
          return <Editor {...p} parent={idea} parentSubmissionId={sub ? +sub : undefined} />
        break
      case 'admin':
        if (me?.admin) return <Admin {...p} />
    }
    return <Empty title="内容不存在或暂不可见" action="返回广场" href="#/ideas" />
  }
  const logo = (
    <a className="logo" href="#/">
      <img src="/mark.svg" alt="" />
      {brand.name}
    </a>
  )
  return (
    <>
      {s.publicBeta && <div className="trial">公开体验版 · 请使用测试邮箱和专用密码，勿发布私人资料</div>}
      {s.trial && <div className="trial">独立体验区 · 仅使用测试资料，数据不进入正式社区</div>}
      <header className="site">
        <div className="wrap bar">
          {logo}
          <nav className={menu ? 'open' : ''} aria-label="主导航" onClick={() => toggle(false)}>
            {[
              ['', '首页'],
              ['ideas', '创意广场'],
              ['gallery', '成果展厅'],
              ['guide', '参与指南'],
            ].map(([path, name]) => (
              <a
                key={path}
                href={'#/' + path}
                aria-current={
                  (page === 'search' || page === 'idea' ? 'ideas' : page || '') === path ? 'page' : undefined
                }
              >
                {name}
              </a>
            ))}
          </nav>
          <div className="tools">
            <a className="ico" href="#/search" aria-label="搜索创意">
              <Search size={21} />
            </a>
            {me ? (
              <span className="account">
                <a className="name" href="#/me">
                  {me.name}
                </a>
                {unread > 0 && (
                  <a className="notice-badge" href="#/me" aria-label={'未读通知 ' + unread + ' 条'} title={'未读通知 ' + unread + ' 条'}>
                    {unread}
                  </a>
                )}
                {myTurn > 0 && (
                  <a
                    className="todo-badge"
                    href="#/me"
                    aria-label={'待我处理 ' + myTurn + ' 项'}
                    title={'待我处理 ' + myTurn + ' 项'}
                  >
                    {myTurn}
                  </a>
                )}
              </span>
            ) : (
              <button onClick={p.login}>登录</button>
            )}
            <a className="btn primary" href={me ? '#/new' : '#/start'}>
              <Plus size={18} />
              发布创意
            </a>
            <button
              className="mobile ico"
              aria-label="导航菜单"
              aria-expanded={menu}
              onClick={() => toggle(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main
        className="wrap"
        key={page === 'start' ? 'start' : hash + '-' + (me?.id || 0)}
        onClick={() => toggle(false)}
      >
        {error && (
          <div role="alert">
            {error} <button onClick={refresh}>重试</button>
          </div>
        )}
        {render()}
      </main>
      <footer className="wrap">
        {logo}
        <span>{brand.english}</span>
        <a href="#/guide">参与指南 ↗</a>
      </footer>
      {auth && !me && <Auth {...p} close={() => open(false)} />}
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
