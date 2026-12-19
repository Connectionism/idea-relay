import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, PencilLine, Save } from 'lucide-react'
import type { PageProps } from './types'
import {
  CRITERION_LABELS,
  KIND_LABELS,
  buildIdeaPayload,
  createCriterion,
  createWizardDraft,
  criterionAriaLabel,
  isCriterionComplete,
  missingCriterionFields,
  type CriterionField,
  type WizardDraft,
  type WizardKind,
} from './wizard'
import './start.css'

const prompts = [
  {
    label: '你想做什么？',
    caption: '先写下脑海里的那句话。',
    example: '我想让读书时划过的重点，变成每天可以复习的卡片。',
  },
  { label: '谁会用它？', caption: '从一个具体的人和场景开始。', example: '想在通勤路上复习的读者' },
  {
    label: '怎样才算做好了？',
    caption: '把验收拆成五项可检查的条件。先填多少都行，保存的是草稿；发布前需补齐。',
    example: '粘贴三条划线，得到三张卡片，翻面能看见原文。',
  },
]

const criterionFields: { key: CriterionField; placeholder: string; max: number; hint?: string }[] = [
  { key: 'input', placeholder: '会输入什么，或按什么步骤操作？例如：粘贴三条划线。', max: 2000 },
  { key: 'expected', placeholder: '应当看到什么可检查的结果？例如：得到三张卡片，翻面能看见原文。', max: 2000 },
  { key: 'method', placeholder: '怎样判定是否达标？例如：逐张对照划线内容与卡片背面。', max: 2000 },
  {
    key: 'tolerance',
    placeholder: '允许多大误差？例如：不允许缺漏或错位。',
    max: 500,
    hint: '默认“不允许误差”，输入框里的内容可直接修改。',
  },
  { key: 'requiredEvidence', placeholder: '需要提交哪些截图、日志、样例或链接？例如：三张卡片的截图。', max: 1000 },
]

type TextField = Exclude<keyof WizardDraft, 'kind' | 'criteria'>

export function Start({ state, act, login, toast }: PageProps) {
  const [step, advance] = useState(0)
  const [form, set] = useState<WizardDraft>(createWizardDraft)
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const owner = useRef(state.me?.id)
  useEffect(() => {
    if (owner.current && owner.current !== state.me?.id) {
      set(createWizardDraft())
      advance(0)
      fail('')
    }
    owner.current = state.me?.id
  }, [state.me?.id])
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [step])
  const ready = !!form.summary.trim()
  const prompt = prompts[step]
  const criterion = form.criteria[0] ?? createCriterion()
  const missing = missingCriterionFields(criterion)
  const criteriaComplete = isCriterionComplete(criterion)
  const status =
    step === 0
      ? form.summary.length + ' / 300'
      : step === 1
        ? form.kind === 'help'
          ? '发布求助前需补齐进度、帮助和材料链接'
          : '以下均选填，可稍后补充'
        : criteriaComplete
          ? '验收条件已填齐'
          : `验收条件还差 ${missing.length} 项`
  function bind(k: TextField) {
    return {
      value: form[k],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        set((prev) => ({ ...prev, [k]: e.target.value }))
        fail('')
      },
    }
  }
  function chooseKind(kind: WizardKind) {
    set((prev) => ({ ...prev, kind }))
    fail('')
  }
  function bindCriterion(key: CriterionField) {
    return {
      value: criterion[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        set((prev) => {
          const [first = createCriterion(), ...rest] = prev.criteria
          return { ...prev, criteria: [{ ...first, [key]: e.target.value }, ...rest] }
        })
        fail('')
      },
    }
  }
  async function save() {
    if (!ready || busy) return
    if (!state.me) return login()
    lock(true)
    try {
      const { id } = await act('idea', buildIdeaPayload(form))
      if (!id) throw Error('请到个人主页核对草稿。')
      location.hash = '/edit/' + id
      toast('已保存到草稿，仅自己可见；发布前可继续补齐验收条件、分类、许可、来源与 AI 说明')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <div className="start">
      <div className="startHead">
        <span>
          <PencilLine size={17} />
          从一句话开始
        </span>
        {!ready && <a href="#/new">直接填写完整表单</a>}
      </div>
      <section className="panel">
        <ol aria-label="整理步骤">
          {['写下想法', '补充场景', '验收条件'].map((label, i) => (
            <li key={label}>
              <button
                aria-current={step === i ? 'step' : undefined}
                disabled={busy || (!ready && i > 0)}
                onClick={() => advance(i)}
              >
                <b>{i < step ? <Check size={15} /> : i + 1}</b>
                {label}
              </button>
            </li>
          ))}
        </ol>
        <h1 tabIndex={-1} ref={title}>
          {prompt.label}
        </h1>
        <p className="muted">{prompt.caption}</p>
        <div className="questions" key={step}>
          {step === 0 && (
            <textarea
              rows={4}
              maxLength={300}
              aria-label="我的想法"
              {...bind('summary')}
              placeholder={'例如，' + prompt.example}
            />
          )}
          {step === 1 && (
            <>
              <fieldset className="kindPicker">
                <legend>发布类型</legend>
                <div className="kindOptions">
                  {(['idea', 'help'] as const).map((value) => (
                    <label key={value} className={'kindOption' + (form.kind === value ? ' active' : '')}>
                      <input
                        type="radio"
                        name="kind"
                        value={value}
                        checked={form.kind === value}
                        aria-label={'发布类型：' + KIND_LABELS[value]}
                        onChange={() => chooseKind(value)}
                      />
                      <span>
                        <b>{KIND_LABELS[value]}</b>
                        <small>
                          {value === 'idea'
                            ? '提出一个想法或真实需求，不要求已有半成品。'
                            : '已有阶段成果，需要别人接手继续做。'}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="kindHint" aria-live="polite">
                  {form.kind === 'help'
                    ? '已选半成品求助：发布前需填写当前进度、需要帮助和 HTTP(S) 材料链接；现在保存的仍是草稿。'
                    : '默认是创意 / 真实需求，不会要求材料链接；只有主动选择半成品求助才按求助发布。'}
                </p>
              </fieldset>
              <input
                maxLength={300}
                aria-label="目标用户"
                placeholder={'例如，' + prompts[1].example}
                {...bind('audience')}
              />
              <label className="field">
                <span>已经做到哪一步？{form.kind === 'help' ? '（发布求助前必填）' : '（选填）'}</span>
                <input aria-label="当前进度" maxLength={100} placeholder="例如，已有网页原型，能导入书签" {...bind('progress')} />
              </label>
              <label className="field">
                <span>希望别人接手什么？{form.kind === 'help' ? '（发布求助前必填）' : '（选填）'}</span>
                <input aria-label="需要帮助" maxLength={160} placeholder="例如，修复分类不准确的问题" {...bind('helpNeeded')} />
              </label>
              {form.kind === 'help' && (
                <label className="field">
                  <span>半成品材料链接（发布求助前必填，HTTP(S)）</span>
                  <input
                    type="url"
                    inputMode="url"
                    aria-label="半成品材料链接"
                    maxLength={2048}
                    placeholder="可公开访问的原型、演示或仓库，https://"
                    {...bind('link')}
                  />
                  <small className="fieldHint">草稿可先不填；发布半成品求助前必须提供有效的 HTTP(S) 链接。</small>
                </label>
              )}
              <label className="field">
                <span>描述使用场景和困难，别粘贴私有源码、密钥或个人资料。</span>
                <textarea
                  rows={4}
                  maxLength={3000}
                  aria-label="使用场景和困难"
                  placeholder="例如，读完一本书很少回看笔记。希望粘贴摘录后，能在手机上逐张复习。"
                  {...bind('description')}
                />
              </label>
            </>
          )}
          {step === 2 && (
            <>
              <p className="draftNote" role="note">
                现在保存的只是草稿，仅自己可见，可先跳过未填项。发布前需补齐五项验收条件，并在编辑页补充分类、使用许可、来源类型与 AI 辅助说明（改编或重写还要上游链接和提交号）；半成品求助还需补齐当前进度、需要帮助和 HTTP(S) 材料链接。
              </p>
              <div className="criterionFields">
                {criterionFields.map((field) => (
                  <label className="field" key={field.key}>
                    <span>{CRITERION_LABELS[field.key]}</span>
                    <textarea
                      rows={2}
                      maxLength={field.max}
                      aria-label={criterionAriaLabel(1, field.key)}
                      placeholder={field.placeholder}
                      {...bindCriterion(field.key)}
                    />
                    {field.hint && <small className="fieldHint">{field.hint}</small>}
                  </label>
                ))}
              </div>
              <p className={'criteriaMeta' + (criteriaComplete ? ' done' : '')} aria-live="polite">
                {criteriaComplete
                  ? '五项验收条件已填写；发布前仍需补充分类、使用许可、来源类型与 AI 辅助说明。'
                  : `还差 ${missing.length} 项：${missing.map((key) => CRITERION_LABELS[key]).join('、')}。可先保存草稿，发布前需补齐。`}
              </p>
            </>
          )}
        </div>
        <div className="startFoot">
          <span>{status}</span>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="startBtns">
          {step > 0 && (
            <button disabled={busy} onClick={() => advance(step - 1)}>
              上一步
            </button>
          )}
          <button
            className={'btn ' + (step === 2 ? 'primary' : 'outline')}
            disabled={!ready || busy}
            onClick={save}
          >
            <Save size={17} />
            {busy ? '保存中…' : state.me ? '保存并完善草稿' : '登录后保存草稿'}
          </button>
          {step < 2 && (
            <button className="btn primary" disabled={!ready || busy} onClick={() => advance(step + 1)}>
              下一步 <ArrowRight size={16} />
            </button>
          )}
        </div>
      </section>
      <p className="muted">
        保存前内容仅保留在当前页面。现在保存的只是草稿，仅自己可见，可暂不填完；发布前需补齐五项验收条件、分类、使用许可、来源类型与 AI 辅助说明（改编或重写另需上游链接和提交号），半成品求助还需补齐当前进度、需要帮助和 HTTP(S) 材料链接，再决定是否发布。
      </p>
    </div>
  )
}
