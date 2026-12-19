import { LICENSE_OPTIONS, MAX_ACCEPTANCE_ITEMS, OUTCOME_STATUSES } from '../src/contract.ts'
import { check, str } from './validate.mjs'

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function criterion(value, strict) {
  check(isRecord(value), '每项验收条件必须是对象')
  return {
    input: str(value.input, 2000, strict),
    expected: str(value.expected, 2000, strict),
    method: str(value.method, 2000, strict),
    tolerance: str(value.tolerance, 500, strict),
    requiredEvidence: str(value.requiredEvidence, 1000, strict),
  }
}

function license(value, required) {
  const text = str(value, 32, false)
  if (!text) {
    check(!required, '请选择使用许可')
    return ''
  }
  check(LICENSE_OPTIONS.includes(text), '使用许可必须从 CC-BY-4.0、MIT、Apache-2.0、AGPL-3.0 中选择')
  return text
}

// Reading is tolerant for old payloads; publishing is strict for new ones.
export function readAcceptance(body, strict = false) {
  check(isRecord(body), '验收数据格式不正确')
  if (Array.isArray(body.criteria)) {
    check(body.criteria.length <= MAX_ACCEPTANCE_ITEMS, `验收条件最多允许 ${MAX_ACCEPTANCE_ITEMS} 项`)
    return { legacy: false, criteria: body.criteria.map((value) => criterion(value, strict)) }
  }
  check(!strict, '新发布内容至少需要一项结构化验收条件')
  return { legacy: true, criteria: str(body.criteria, 3000, false) }
}

export function ideaContract(body, draft = false) {
  check(isRecord(body), '创意数据格式不正确')
  const acceptance = readAcceptance(body, !draft)
  if (!draft) {
    check(!acceptance.legacy && acceptance.criteria.length > 0, '新发布内容至少需要一项结构化验收条件')
  }
  return { ...acceptance, license: license(body.license, !draft) }
}

export function workContract(body, acceptance) {
  check(isRecord(body), '成果数据格式不正确')
  const code = license(body.license, true)
  if (acceptance.legacy) {
    str(body.checklist, 3000)
    str(body.evidence, 3000)
    return { outcomes: null, license: code }
  }
  const needed = acceptance.criteria.length
  check(Array.isArray(body.outcomes), '请逐项填写验收条件的自测结果与证据')
  check(needed > 0, '认领版本的验收标准异常，请联系发起人更新')
  check(body.outcomes.length === needed, `需逐项填写 ${needed} 条验收条件，不能漏项或多填`)
  const outcomes = body.outcomes.map((outcome, index) => {
    const label = `第 ${index + 1} 项`
    check(isRecord(outcome), label + '自测结果格式不正确')
    check(OUTCOME_STATUSES.includes(outcome.status), label + '请选择自测结果')
    const actual = str(outcome.actual, 4000)
    const evidence = str(outcome.evidence, 4000, outcome.status !== 'untested')
    return { actual, evidence, status: outcome.status }
  })
  return { outcomes, license: code }
}
