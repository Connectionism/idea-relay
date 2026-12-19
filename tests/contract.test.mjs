import test from 'node:test'
import assert from 'node:assert/strict'
import { ideaContract, readAcceptance, workContract } from '../server/contract.mjs'

const criterion = {
  input: '输入一段 60 秒录音',
  expected: '生成带时间戳的摘要',
  method: '导入固定样本并核对输出',
  tolerance: '时间戳误差不超过 1 秒',
  requiredEvidence: '输出文件与核对记录',
}
const acceptance = { legacy: false, criteria: [criterion] }

test('新发布接受完整结构化验收条件并归一化许可', () => {
  const result = ideaContract(
    {
      criteria: [{ ...criterion, input: '  输入一段 60 秒录音  ' }],
      license: ' MIT ',
    },
    false,
  )
  assert.deepEqual(result, {
    legacy: false,
    criteria: [{ ...criterion, input: '输入一段 60 秒录音' }],
    license: 'MIT',
  })
})

test('旧 criteria 自由文本可读且明确标记 legacy，但不能作为新发布标准', () => {
  const legacy = { criteria: '  支持导入并导出笔记。  ' }
  assert.deepEqual(readAcceptance(legacy), { legacy: true, criteria: '支持导入并导出笔记。' })
  assert.deepEqual(ideaContract(legacy, true), {
    legacy: true,
    criteria: '支持导入并导出笔记。',
    license: '',
  })
  assert.throws(() => ideaContract(legacy, false), /新发布内容至少需要一项结构化验收条件/)
})

test('新发布拒绝空验收数组与缺少任一要素的条件；草稿可暂存未完成内容', () => {
  assert.throws(() => ideaContract({ criteria: [], license: 'MIT' }, false), /至少需要一项/)
  assert.deepEqual(ideaContract({ criteria: [], license: 'MIT' }, true), {
    legacy: false,
    criteria: [],
    license: 'MIT',
  })
  for (const key of ['input', 'expected', 'method', 'tolerance', 'requiredEvidence']) {
    assert.throws(
      () => ideaContract({ criteria: [{ ...criterion, [key]: '  ' }], license: 'MIT' }, false),
      /请填写必要信息/,
      key,
    )
  }
  const partial = ideaContract({ criteria: [{ expected: '草稿里的预期' }], license: '' }, true)
  assert.deepEqual(partial.criteria[0], {
    input: '',
    expected: '草稿里的预期',
    method: '',
    tolerance: '',
    requiredEvidence: '',
  })
})

test('许可只能是白名单代码，含糊文本和空值不能发布', () => {
  for (const bad of ['', '随便用', '测试', '仅供演示', 'MIT OR WTFPL']) {
    assert.throws(() => ideaContract({ criteria: [criterion], license: bad }, false), /使用许可/, bad)
  }
  for (const code of ['CC-BY-4.0', 'MIT', 'Apache-2.0', 'AGPL-3.0']) {
    assert.equal(ideaContract({ criteria: [criterion], license: code }, false).license, code)
  }
})

test('逐项成果必须与条件数量一致，通过/未通过须有证据，未测可无证据', () => {
  const body = {
    license: 'MIT',
    outcomes: [{ actual: '逐项复现通过', evidence: '输出记录', status: 'passed' }],
  }
  assert.deepEqual(workContract(body, acceptance), {
    license: 'MIT',
    outcomes: body.outcomes,
  })
  assert.deepEqual(
    workContract({ ...body, outcomes: [{ actual: '没跑', evidence: '', status: 'untested' }] }, acceptance)
      .outcomes,
    [{ actual: '没跑', evidence: '', status: 'untested' }],
  )
  assert.throws(() => workContract({ ...body, outcomes: [] }, acceptance), /需逐项填写 1 条/)
  assert.throws(
    () => workContract({ ...body, outcomes: [...body.outcomes, ...body.outcomes] }, acceptance),
    /不能漏项或多填/,
  )
  assert.throws(() => workContract({ ...body, outcomes: [{ ...body.outcomes[0], actual: ' ' }] }, acceptance), /请填写必要信息/)
  assert.throws(
    () => workContract({ ...body, outcomes: [{ ...body.outcomes[0], status: 'passed', evidence: '' }] }, acceptance),
    /请填写必要信息/,
  )
  assert.throws(
    () => workContract({ ...body, outcomes: [{ ...body.outcomes[0], status: 'failed', evidence: ' ' }] }, acceptance),
    /请填写必要信息/,
  )
  assert.throws(
    () => workContract({ ...body, outcomes: [{ ...body.outcomes[0], status: 'done' }] }, acceptance),
    /请选择自测结果/,
  )
  assert.throws(() => workContract({ ...body, outcomes: null }, acceptance), /请逐项填写/)
  assert.throws(() => workContract({ ...body, license: '随便用' }, acceptance), /使用许可/)
})

test('旧版本成果仍按自由文本验收，但许可仍须明确', () => {
  const legacy = { legacy: true, criteria: '旧标准' }
  const body = { checklist: '已完成', evidence: '旧证据', license: 'Apache-2.0' }
  assert.deepEqual(workContract(body, legacy), { outcomes: null, license: 'Apache-2.0' })
  assert.throws(() => workContract({ ...body, license: '试用' }, legacy), /使用许可/)
  assert.throws(() => workContract({ ...body, checklist: '' }, legacy), /请填写必要信息/)
})
