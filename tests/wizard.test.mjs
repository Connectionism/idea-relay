import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  CRITERION_FIELDS,
  CRITERION_LABELS,
  DEFAULT_TOLERANCE,
  KIND_LABELS,
  TITLE_MAX_LENGTH,
  buildCriteria,
  buildIdeaPayload,
  createCriterion,
  createWizardDraft,
  criterionAriaLabel,
  extractTitle,
  isBlankCriterion,
  isCriterionComplete,
  missingCriterionFields,
  normalizeCriterion,
} from '../src/wizard.ts'

test('extractTitle 从首句提取，短句保持原样', () => {
  assert.equal(extractTitle('把读过的书变成复习卡片'), '把读过的书变成复习卡片')
  assert.equal(extractTitle('把读过的书变成复习卡片。最好还能导出！'), '把读过的书变成复习卡片')
  assert.equal(extractTitle('  先做卡片？？\n再谈导出！！  '), '先做卡片')
  assert.equal(extractTitle(''), '')
  assert.equal(extractTitle(' \n\t　 '), '')
})

test('extractTitle 压缩换行与多余空白', () => {
  assert.equal(
    extractTitle('  想做一款\n\n  帮读者整理   读书笔记的工具。第二句也完整保留。  '),
    '想做一款 帮读者整理 读书笔记的工具',
  )
  assert.equal(extractTitle('第一行没有标点\n第二行继续说明'), '第一行没有标点 第二行继续说明')
})

test('extractTitle 超过 36 字才截断并加省略号，按字符而不是 UTF-16 码元计数', () => {
  assert.equal(TITLE_MAX_LENGTH, 36)
  const exact = '字'.repeat(36)
  assert.equal(extractTitle(exact), exact)
  assert.equal(extractTitle(exact + '多'), exact + '…')
  const long = '我想让读书时划过的重点自动变成每天可以复习的卡片并且支持按关键词整理导出到手机和电脑上，最好还能打印出来'
  assert.ok(Array.from(long).length > 36)
  assert.equal(extractTitle(long), Array.from(long).slice(0, 36).join('') + '…')
  const emoji = '😀'.repeat(40)
  const short = extractTitle(emoji)
  assert.equal(short, '😀'.repeat(36) + '…')
  assert.equal(Array.from(short).length, 37)
  assert.equal(short.isWellFormed(), true)
})

test('extractTitle 处理中英文标点、小数与网址中的句点、前导省略号', () => {
  assert.equal(extractTitle('Build a reading card tool. Then export it to Anki!'), 'Build a reading card tool')
  assert.equal(extractTitle('可以导出成 Anki 吗?当然可以。'), '可以导出成 Anki 吗')
  assert.equal(extractTitle('先做卡片.再导出。'), '先做卡片')
  assert.equal(
    extractTitle('支持 3.5 小时续航的阅读灯，详情见 example.com 说明。'),
    '支持 3.5 小时续航的阅读灯，详情见 example.com 说明',
  )
  assert.equal(extractTitle('……嗯，先做卡片。再说别的。'), '嗯，先做卡片')
  assert.equal(extractTitle('Wait... really? yes.'), 'Wait')
})

test('createCriterion 默认五项齐全、容忍范围有可见默认值且每次返回新对象', () => {
  const first = createCriterion()
  const second = createCriterion()
  assert.deepEqual(first, {
    input: '',
    expected: '',
    method: '',
    tolerance: DEFAULT_TOLERANCE,
    requiredEvidence: '',
  })
  assert.equal(DEFAULT_TOLERANCE, '不允许误差')
  first.input = '改动'
  assert.equal(second.input, '')
  assert.deepEqual(CRITERION_FIELDS, ['input', 'expected', 'method', 'tolerance', 'requiredEvidence'])
  assert.deepEqual(CRITERION_LABELS, {
    input: '输入/操作步骤',
    expected: '预期输出',
    method: '判定方法',
    tolerance: '容忍范围',
    requiredEvidence: '所需证据',
  })
  assert.deepEqual(KIND_LABELS, { idea: '创意 / 真实需求', help: '半成品求助' })
  assert.deepEqual(
    CRITERION_FIELDS.map((field) => criterionAriaLabel(1, field)),
    ['验收条件1输入', '验收条件1预期输出', '验收条件1判定方法', '验收条件1容忍范围', '验收条件1所需证据'],
  )
})

test('isBlankCriterion 识别未动过的空行、纯空白和清空容忍范围的空行', () => {
  assert.equal(isBlankCriterion(createCriterion()), true)
  assert.equal(
    isBlankCriterion({ input: ' ', expected: '\n', method: '\t', tolerance: '  ', requiredEvidence: '　' }),
    true,
  )
  assert.equal(isBlankCriterion({ ...createCriterion(), expected: '得到卡片' }), false)
  assert.equal(isBlankCriterion({ ...createCriterion(), requiredEvidence: '截图' }), false)
  assert.equal(isBlankCriterion({ ...createCriterion(), tolerance: '允许 1 秒误差' }), false)
  assert.equal(isBlankCriterion({ ...createCriterion(), tolerance: '', input: '粘贴三条划线' }), false)
})

test('buildCriteria 过滤空行、保留未完成草稿并逐字段 trim', () => {
  const rows = [
    createCriterion(),
    { input: ' 粘贴三条划线 ', expected: '', method: ' 翻面对照 ', tolerance: ' 不允许错位 ', requiredEvidence: '' },
    { ...createCriterion(), tolerance: ' 允许 1 秒误差 ' },
    { input: ' ', expected: ' ', method: ' ', tolerance: ' ', requiredEvidence: ' ' },
  ]
  assert.deepEqual(buildCriteria(rows), [
    { input: '粘贴三条划线', expected: '', method: '翻面对照', tolerance: '不允许错位', requiredEvidence: '' },
    { input: '', expected: '', method: '', tolerance: '允许 1 秒误差', requiredEvidence: '' },
  ])
  assert.deepEqual(buildCriteria([createCriterion(), createCriterion()]), [])
  assert.deepEqual(normalizeCriterion({ input: ' a ', expected: ' b ', method: ' c ', tolerance: ' d ', requiredEvidence: ' e ' }), {
    input: 'a',
    expected: 'b',
    method: 'c',
    tolerance: 'd',
    requiredEvidence: 'e',
  })
})

test('missingCriterionFields / isCriterionComplete 标出草稿还缺哪些项', () => {
  assert.deepEqual(missingCriterionFields(createCriterion()), ['input', 'expected', 'method', 'requiredEvidence'])
  assert.equal(isCriterionComplete(createCriterion()), false)
  const partial = { ...createCriterion(), expected: '只写了预期输出', tolerance: ' ' }
  assert.deepEqual(missingCriterionFields(partial), ['input', 'method', 'tolerance', 'requiredEvidence'])
  assert.equal(isCriterionComplete(partial), false)
  const complete = {
    input: '粘贴三条划线',
    expected: '得到三张卡片',
    method: '逐张翻面对照原文',
    tolerance: '不允许错位',
    requiredEvidence: '三张卡片截图',
  }
  assert.deepEqual(missingCriterionFields(complete), [])
  assert.equal(isCriterionComplete(complete), true)
})

test('buildIdeaPayload 默认显式发送 idea 草稿，摘要保留原句，未填验收行不塞进 expected', () => {
  const draft = createWizardDraft()
  assert.equal(draft.kind, 'idea')
  assert.deepEqual(draft.criteria, [createCriterion()])
  const summary = '  第一句\n  保留  原样。第二句也完整保留。  '
  const payload = buildIdeaPayload({
    ...draft,
    summary,
    audience: ' 通勤读者 ',
    description: ' 通勤时想复习 ',
    progress: ' 已有原型 ',
    helpNeeded: ' 修复排序 ',
    link: 'https://example.invalid/should-not-leak',
  })
  assert.equal(payload.draft, true)
  assert.equal(payload.kind, 'idea')
  assert.equal(payload.title, '第一句 保留 原样')
  assert.equal(payload.title, extractTitle(summary))
  assert.equal(payload.summary, summary)
  assert.equal(payload.audience, '通勤读者')
  assert.equal(payload.description, '通勤时想复习')
  assert.equal(payload.progress, '已有原型')
  assert.equal(payload.helpNeeded, '修复排序')
  assert.equal(payload.link, '')
  assert.deepEqual(payload.criteria, [])
  assert.equal(Object.hasOwn(payload, 'kind'), true)
  assert.equal(Object.hasOwn(payload, 'category'), false)
  assert.equal(buildIdeaPayload({ ...draft, kind: 'unexpected', summary: '兜底' }).kind, 'idea')
})

test('buildIdeaPayload 只有显式选择 help 才带 kind=help 与材料链接', () => {
  const payload = buildIdeaPayload({
    ...createWizardDraft(),
    kind: 'help',
    summary: '做了一半的卡片工具，需要人接手修排序。',
    progress: '已有网页原型',
    helpNeeded: '修复跨月排序',
    link: ' https://example.invalid/prototype ',
  })
  assert.equal(payload.kind, 'help')
  assert.equal(payload.link, 'https://example.invalid/prototype')
  assert.equal(payload.progress, '已有网页原型')
  assert.equal(payload.helpNeeded, '修复跨月排序')
  assert.equal(payload.title, '做了一半的卡片工具，需要人接手修排序')
})

test('五项验收字段分别落到 input/expected/method/tolerance/requiredEvidence，草稿可保留不完整项', () => {
  const filled = {
    input: ' 粘贴三条划线 ',
    expected: ' 得到三张卡片 ',
    method: ' 逐张翻面对照原文 ',
    tolerance: ' 不允许错位 ',
    requiredEvidence: ' 三张卡片截图 ',
  }
  const completed = buildIdeaPayload({ ...createWizardDraft(), summary: '做卡片。', criteria: [filled] })
  assert.deepEqual(completed.criteria, [
    {
      input: '粘贴三条划线',
      expected: '得到三张卡片',
      method: '逐张翻面对照原文',
      tolerance: '不允许错位',
      requiredEvidence: '三张卡片截图',
    },
  ])
  assert.equal(completed.criteria[0].expected, '得到三张卡片')

  const partial = buildIdeaPayload({
    ...createWizardDraft(),
    summary: '草稿可以先不完整。',
    criteria: [{ ...createCriterion(), expected: '只写了预期输出', tolerance: ' ' }],
  })
  assert.deepEqual(partial.criteria, [
    { input: '', expected: '只写了预期输出', method: '', tolerance: '', requiredEvidence: '' },
  ])
  assert.equal(partial.draft, true)
  assert.equal(partial.kind, 'idea')

  const defaultToleranceKept = buildIdeaPayload({
    ...createWizardDraft(),
    summary: '保留默认容忍范围。',
    criteria: [{ ...createCriterion(), expected: '只写了预期输出' }],
  })
  assert.deepEqual(defaultToleranceKept.criteria, [
    { input: '', expected: '只写了预期输出', method: '', tolerance: DEFAULT_TOLERANCE, requiredEvidence: '' },
  ])
})

test('旧客户端未传 kind：仅 helpNeeded 且带有效 HTTP(S) 材料链接才推断为 help', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-wizard-'))
  const env = { ...process.env, DB_PATH: join(dir, 'wizard.sqlite'), PORT: '0', RELAY_ANTI_ABUSE: 'off' }
  const service = spawn(process.execPath, ['server/index.mjs'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  })
  t.after(async () => {
    if (service.exitCode === null && service.signalCode === null) {
      const exit = once(service, 'exit')
      service.kill()
      await exit
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  })
  const origin = String((await once(service.stdout, 'data'))[0]).trim()
  let cookie = ''
  async function call(path, body, expected = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Origin: origin, 'X-Relay': '1', 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    })
    const json = await res.json()
    assert.equal(res.status, expected, path + ' ' + (json.error || ''))
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    return json
  }
  await call('register', { name: 'wizard', email: 'wizard@example.invalid', password: 'testing-only-123' })
  const seed = {
    title: '旧客户端',
    category: '效率工具',
    summary: '摘要',
    description: '描述',
    license: 'MIT',
    draft: false,
    criteria: [
      {
        input: '输入样例',
        expected: '得到结果',
        method: '对照样例',
        tolerance: '不允许误差',
        requiredEvidence: '运行记录',
      },
    ],
  }
  const noLink = await call('idea', { ...seed, progress: '已有原型', helpNeeded: '需要人接手' })
  await call(
    'idea',
    { ...seed, progress: '已有原型', helpNeeded: '需要人接手', link: 'ftp://example.invalid/material' },
    400,
  )
  await call('idea', { ...seed, helpNeeded: '需要人接手', link: 'https://example.invalid/material' }, 400)
  const withLink = await call('idea', {
    ...seed,
    progress: '已有原型',
    helpNeeded: '需要人接手',
    link: 'https://example.invalid/material',
  })
  const explicitIdea = await call('idea', {
    ...seed,
    kind: 'idea',
    progress: '已有原型',
    helpNeeded: '只是备注',
    link: 'https://example.invalid/note',
  })
  await call('idea', { ...seed, kind: 'help', progress: '已有原型', helpNeeded: '需要人接手' }, 400)
  const explicitHelp = await call('idea', {
    ...seed,
    kind: 'help',
    progress: '已有原型',
    helpNeeded: '需要人接手',
    link: 'https://example.invalid/material',
  })
  const state = await call('state')
  const byId = (id) => state.ideas.find((idea) => idea.id === id)
  assert.equal(byId(noLink.id).kind, 'idea')
  assert.equal(byId(noLink.id).link, '')
  assert.equal(byId(withLink.id).kind, 'help')
  assert.equal(byId(withLink.id).link, 'https://example.invalid/material')
  assert.equal(byId(explicitIdea.id).kind, 'idea')
  assert.equal(byId(explicitIdea.id).link, 'https://example.invalid/note')
  assert.equal(byId(explicitHelp.id).kind, 'help')
  assert.equal(byId(explicitHelp.id).link, 'https://example.invalid/material')
})
