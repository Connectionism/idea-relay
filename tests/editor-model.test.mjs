import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPayload,
  criteriaGaps,
  editorBackupKey,
  formatSaveTime,
  isDirty,
  makeBackup,
  parseBackup,
  parseTags,
  publishReadiness,
  serializePayload,
  validateSave,
} from '../src/editorModel.ts'

const criterion = (extra = {}) => ({
  input: '完成一分钟专注并打开周视图',
  expected: '可展示本周总时长',
  method: '对照专注记录与周汇总',
  tolerance: '不允许误差',
  requiredEvidence: '周汇总截图',
  ...extra,
})

const seed = (extra = {}) => ({
  kind: 'idea',
  title: '离线专注钟',
  summary: '帮学生记录每天专注时长',
  description: '一个离线网页，记录专注时间并汇总。',
  progress: '',
  helpNeeded: '',
  problem: '',
  audience: '',
  outcome: '',
  criteria: [],
  category: '效率工具',
  tags: [],
  references: '',
  source: '',
  license: 'MIT',
  link: '',
  parentId: null,
  parentSubmissionId: null,
  ...extra,
})

test('idea 基础 5 项填完但验收条件不完整：未就绪，进度不是 6/6', () => {
  const data = seed()
  const broken = criterion({ method: '  ', tolerance: '' })
  const readiness = publishReadiness(data, [broken])
  assert.equal(readiness.ready, false)
  assert.equal(readiness.total, 6)
  assert.equal(readiness.done, 5)
  assert.notEqual(`${readiness.done}/${readiness.total}`, '6/6')
  assert.deepEqual(readiness.missing.map((m) => m.key), ['criteria'])
  assert.match(readiness.missing[0].detail, /第 1 项缺少：判定方法、容忍范围/)

  const validation = validateSave('publish', data, [broken])
  assert.equal(validation.ok, false)
  assert.match(validation.message, /^请填写：验收条件（第 1 项缺少：判定方法、容忍范围）$/)
  assert.deepEqual(validation.invalid, ['criterion.0.method', 'criterion.0.tolerance'])
  assert.equal('title' in Object.fromEntries(validation.missing.map((m) => [m.key, m])), false)

  const gaps = criteriaGaps([broken, criterion()])
  assert.equal(gaps.length, 1)
  assert.equal(gaps[0].index, 0)
  assert.deepEqual(gaps[0].fields, ['method', 'tolerance'])
})

test('验收条件缺失或为空：未就绪，指出至少 1 项或第几项缺哪些子项', () => {
  const empty = publishReadiness(seed(), [])
  assert.equal(empty.ready, false)
  assert.equal(empty.done, 5)
  assert.equal(empty.missing[0].detail, '至少填写 1 项')
  const validation = validateSave('publish', seed(), [])
  assert.equal(validation.ok, false)
  assert.match(validation.message, /验收条件（至少填写 1 项）/)
  assert.deepEqual(validation.invalid, ['criteria'])

  const second = criterion({ input: '', requiredEvidence: '  ' })
  const two = validateSave('publish', seed(), [criterion(), second, { ...criterion(), expected: '' }])
  assert.equal(two.ok, false)
  assert.deepEqual(two.invalid, [
    'criterion.1.input',
    'criterion.1.requiredEvidence',
    'criterion.2.expected',
  ])
  assert.match(two.message, /第 2 项缺少：输入、所需证据；第 3 项缺少：预期输出/)
})

test('help 只缺链接：missing 只有材料链接，不点名已填的当前进度和需要帮助', () => {
  const data = seed({ kind: 'help', progress: '已有网页原型', helpNeeded: '改进自动分类逻辑', link: '' })
  const readiness = publishReadiness(data, [criterion()])
  assert.equal(readiness.ready, false)
  assert.equal(readiness.total, 9)
  assert.equal(readiness.done, 8)
  assert.deepEqual(readiness.missing, [{ key: 'link', label: '半成品材料链接' }])
  assert.deepEqual(readiness.missing.map((m) => m.key), ['link'])
  assert.ok(!readiness.missing.some((m) => m.key === 'progress' || m.key === 'helpNeeded'))

  const validation = validateSave('publish', data, [criterion()])
  assert.equal(validation.ok, false)
  assert.equal(validation.message, '请填写：半成品材料链接')
  assert.ok(!validation.message.includes('当前进度'))
  assert.ok(!validation.message.includes('需要帮助'))
  assert.deepEqual(validation.invalid, ['link'])
})

test('help 缺少的求助三项逐项计数，已填的不会被误报', () => {
  const onlyProgress = seed({ kind: 'help', progress: '已有原型', helpNeeded: '', link: 'https://example.invalid/demo' })
  const result = publishReadiness(onlyProgress, [criterion()])
  assert.equal(result.total, 9)
  assert.equal(result.done, 8)
  assert.deepEqual(result.missing, [{ key: 'helpNeeded', label: '需要帮助' }])

  const none = publishReadiness(seed({ kind: 'help' }), [criterion()])
  assert.equal(none.done, 6)
  assert.deepEqual(none.missing.map((m) => m.key), ['progress', 'helpNeeded', 'link'])

  // 同为 idea 时进度/求助/链接不是必填，真实分母是 6。
  const idea = publishReadiness(seed({ kind: 'idea', progress: '', link: '' }), [criterion()])
  assert.equal(idea.ready, true)
  assert.equal(idea.total, 6)
  assert.equal(idea.done, 6)
})

test('全部满足时 ready，显示 N/N，发布校验通过', () => {
  const ideaData = seed()
  const idea = publishReadiness(ideaData, [criterion(), criterion()])
  assert.equal(idea.ready, true)
  assert.equal(idea.done, 6)
  assert.equal(idea.total, 6)
  assert.deepEqual(idea.missing, [])
  const ideaValidation = validateSave('publish', ideaData, [criterion()])
  assert.equal(ideaValidation.ok, true)
  assert.equal(ideaValidation.message, '')
  assert.deepEqual(ideaValidation.invalid, [])

  const helpData = seed({
    kind: 'help',
    progress: '已有原型',
    helpNeeded: '改进分类',
    link: 'https://example.invalid/demo',
  })
  const help = publishReadiness(helpData, [criterion()])
  assert.equal(help.ready, true)
  assert.equal(help.done, 9)
  assert.equal(help.total, 9)
  assert.deepEqual(help.missing, [])
  assert.equal(validateSave('publish', helpData, [criterion()]).ok, true)
})

test('基础字段缺失逐项列出：标题、介绍、描述、分类、许可', () => {
  const empty = seed({ title: ' ', summary: '', description: '\n', category: '', license: '' })
  const validation = validateSave('publish', empty, [])
  assert.equal(validation.ok, false)
  assert.deepEqual(
    validation.missing.map((m) => m.key),
    ['title', 'summary', 'description', 'category', 'license', 'criteria'],
  )
  assert.equal(
    validation.message,
    '请填写：创意标题、一句话介绍、创意描述、分类、使用许可、验收条件（至少填写 1 项）',
  )
  assert.deepEqual(validation.invalid.slice(0, 5), ['title', 'summary', 'description', 'category', 'license'])
  assert.equal(validation.invalid.includes('criteria'), true)
})

test('草稿只要求标题，其余必填不挡住保存草稿', () => {
  const empty = seed({ title: '', summary: '', description: '', category: '', license: '' })
  const blocked = validateSave('draft', empty, [])
  assert.equal(blocked.ok, false)
  assert.equal(blocked.message, '请填写：创意标题')
  assert.deepEqual(blocked.missing, [{ key: 'title', label: '创意标题' }])
  assert.deepEqual(blocked.invalid, ['title'])
  assert.equal(blocked.readiness.ready, false)

  const titled = validateSave('draft', seed({ title: '只有标题', summary: '', description: '', category: '', license: '' }), [])
  assert.equal(titled.ok, true)
  assert.equal(titled.message, '')
  assert.deepEqual(titled.invalid, [])
  // 草稿可用不代表已满足发布准备。
  assert.equal(titled.readiness.ready, false)

  const titleOnly = validateSave('draft', seed({ title: '只有标题' }), [])
  assert.equal(titleOnly.ok, true)
  const helpDraft = validateSave('draft', seed({ kind: 'help', title: '求助草稿' }), [])
  assert.equal(helpDraft.ok, true)
})

test('payload 快照：标签去重、序列化稳定、能比较 dirty', () => {
  assert.deepEqual(parseTags('阅读, 日期、阅读  工具'), ['阅读', '日期', '工具'])
  assert.deepEqual(parseTags(' ，, '), [])
  const data = seed({ tags: ['旧标签'] })
  const a = buildPayload(data, [criterion()], '阅读,日期')
  const b = buildPayload(seed({ title: '离线专注钟', tags: [] }), [{ ...criterion() }], '阅读、日期、阅读')
  assert.deepEqual(a.tags, ['阅读', '日期'])
  assert.deepEqual(a.criteria, [criterion()])
  assert.equal(serializePayload(a), serializePayload(b))
  const baseline = serializePayload(a)
  assert.equal(isDirty(b, baseline), false)
  assert.equal(isDirty(buildPayload(data, [criterion()], '阅读,日期,新增'), baseline), true)
  assert.equal(isDirty(buildPayload(seed({ title: '改过的标题' }), [criterion()], '阅读,日期'), baseline), true)
  // 修改快照不会反向污染传入的 criteria 数组。
  a.criteria[0].input = '被改了'
  assert.equal(criterion().input, '完成一分钟专注并打开周视图')
})

test('本地备份 key 按用户、创作类型、id、模板、来源成果区分', () => {
  const template = { title: '模板甲', summary: '摘要', description: '描述', category: '效率工具', kind: 'idea' }
  const key = (extra) => editorBackupKey({ userId: 7, mode: 'new', ...extra })
  const keys = [
    key({}),
    key({ userId: 8 }),
    key({ mode: 'template', template }),
    key({ mode: 'template', template: { ...template, title: '模板乙' } }),
    key({ mode: 'edit', ideaId: 11 }),
    key({ mode: 'edit', ideaId: 12 }),
    key({ mode: 'fork', parentId: 11 }),
    key({ mode: 'fork', parentId: 11, parentSubmissionId: 3 }),
  ]
  assert.equal(new Set(keys).size, keys.length)
  assert.match(keys[0], /u7\.new$/)
  assert.match(keys[4], /u7\.edit\.11$/)
  // 模板 key 稳定，不依赖对象引用或调用次数。
  assert.equal(key({ mode: 'template', template: { ...template } }), key({ mode: 'template', template }))
  assert.equal(key({}), key({}))
})

test('备份写入与解析：往返保留内容，脏数据被拒绝', () => {
  const state = {
    data: {
      ...seed({ kind: 'help', progress: '已有原型', helpNeeded: '改进分类', link: '' }),
      origin: 'original',
      sourceRepo: '',
      sourceCommit: '',
      dependencies: '无',
      aiDisclosure: '未使用 AI',
      agentAssisted: true,
    },
    criteria: [criterion({ tolerance: '' })],
    tagLine: '阅读、效率',
    artifactIds: [3, 5],
    agentAssisted: true,
  }
  const raw = makeBackup(state, 1766000000000)
  const parsed = parseBackup(raw)
  assert.ok(parsed)
  assert.equal(parsed.savedAt, 1766000000000)
  assert.deepEqual(parsed.state.criteria, state.criteria)
  assert.equal(parsed.state.tagLine, '阅读、效率')
  assert.equal(parsed.state.data.kind, 'help')
  assert.equal(parsed.state.data.progress, '已有原型')
  assert.equal(parsed.state.data.link, '')
  assert.equal(parsed.state.data.origin, 'original')
  assert.equal(parsed.state.data.aiDisclosure, '未使用 AI')
  assert.equal(parsed.state.data.dependencies, '无')
  assert.deepEqual(parsed.state.artifactIds, [3, 5])
  assert.equal(parsed.state.agentAssisted, true)
  assert.deepEqual(parsed.state.data.tags, ['阅读', '效率'])
  assert.deepEqual(parsed.state.data.criteria, [])
  // 恢复后的快照与备份前时刻的快照一致。
  assert.equal(
    serializePayload(
      buildPayload(parsed.state.data, parsed.state.criteria, parsed.state.tagLine, {
        artifactIds: parsed.state.artifactIds,
        agentAssisted: parsed.state.agentAssisted,
      }),
    ),
    serializePayload(
      buildPayload(state.data, state.criteria, state.tagLine, {
        artifactIds: state.artifactIds,
        agentAssisted: state.agentAssisted,
      }),
    ),
  )
  assert.equal(parseBackup(null), null)
  assert.equal(parseBackup('not json'), null)
  assert.equal(parseBackup('[]'), null)
  assert.equal(parseBackup(JSON.stringify({ v: 2, at: 1, data: {}, criteria: [], tagLine: '' })), null)
  assert.equal(parseBackup(JSON.stringify({ v: 1, at: 'x', data: {}, criteria: [], tagLine: '' })), null)
  assert.equal(parseBackup(JSON.stringify({ v: 1, at: 1, data: {}, criteria: {}, tagLine: '' })), null)
  assert.equal(parseBackup(JSON.stringify({ v: 1, at: 1, data: {}, criteria: [null], tagLine: '' })), null)
  // 字段类型容错，不把非字符串内容带进表单。
  const tolerant = parseBackup(
    JSON.stringify({ v: 1, at: 5, data: { title: 42, kind: 'odd', tags: 'x' }, criteria: [{ input: 1 }], tagLine: 'a' }),
  )
  assert.ok(tolerant)
  assert.equal(tolerant.state.data.title, '')
  assert.equal(tolerant.state.data.kind, 'idea')
  assert.equal(tolerant.state.criteria[0].input, '')
  assert.deepEqual(tolerant.state.artifactIds, [])
  assert.equal(tolerant.state.agentAssisted, false)
  assert.equal(parseBackup(JSON.stringify({ v: 1, at: 1, data: {}, criteria: [], tagLine: '', artifactIds: 'x' })), null)
  assert.equal(parseBackup(JSON.stringify({ v: 1, at: 1, data: {}, criteria: [], tagLine: '', artifactIds: [-1] })), null)
})

test('生产反滥用模式：来源、AI 说明、长度与改编上游字段和进度/报错同源', () => {
  const base = seed()
  const shortDescription = publishReadiness(base, [criterion()], { strict: true })
  assert.equal(shortDescription.total, 8)
  assert.equal(shortDescription.ready, false)
  assert.deepEqual(
    shortDescription.missing.map((m) => [m.key, m.detail]),
    [
      ['description', '至少 20 个字'],
      ['origin', undefined],
      ['aiDisclosure', undefined],
    ],
  )
  const validation = validateSave('publish', base, [criterion()], { strict: true })
  assert.equal(validation.ok, false)
  assert.match(validation.message, /创意描述（至少 20 个字）/)
  assert.match(validation.message, /来源类型/)
  assert.match(validation.message, /AI 辅助说明/)
  assert.deepEqual(validation.invalid, ['description', 'origin', 'aiDisclosure'])

  // Legacy fixture servers expose antiAbuse=false; their old fixtures remain publishable.
  const legacy = publishReadiness(base, [criterion()], { strict: false })
  assert.equal(legacy.total, 6)
  assert.equal(legacy.ready, true)

  const original = seed({
    description: '一个离线网页，用来记录每天的专注时间并汇总成本周视图。',
    origin: 'original',
    aiDisclosure: '未使用 AI',
  })
  const ok = publishReadiness(original, [criterion()], { strict: true })
  assert.equal(ok.total, 8)
  assert.equal(ok.done, 8)
  assert.equal(ok.ready, true)

  const derived = seed({
    ...original,
    origin: 'derived',
    sourceRepo: '',
    sourceCommit: '',
  })
  const derivedMissing = validateSave('publish', derived, [criterion()], { strict: true })
  assert.equal(derivedMissing.ok, false)
  assert.deepEqual(derivedMissing.invalid, ['sourceRepo', 'sourceCommit'])
  assert.match(derivedMissing.message, /上游仓库或来源链接、上游提交号或版本/)
  assert.equal(derivedMissing.readiness.total, 10)
  assert.equal(derivedMissing.readiness.done, 8)

  const derivedDone = validateSave(
    'publish',
    { ...derived, sourceRepo: 'https://example.invalid/upstream', sourceCommit: 'abc123' },
    [criterion()],
    { strict: true },
  )
  assert.equal(derivedDone.ok, true)
  assert.equal(derivedDone.readiness.total, 10)
})

test('自动保存时间格式为 HH:MM', () => {
  const at = new Date(2026, 0, 2, 9, 5, 30).getTime()
  assert.equal(formatSaveTime(at), '09:05')
  const late = new Date(2026, 0, 2, 23, 59, 0).getTime()
  assert.equal(formatSaveTime(late), '23:59')
})
