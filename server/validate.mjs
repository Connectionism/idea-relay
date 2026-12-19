export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(condition, message = '参数格式有误', status = 400) {
  if (!condition) throw new ApiError(message, status)
}
export const allowed = (condition) => check(condition, '没有操作权限', 403)
export function id(value) {
  check(Number.isSafeInteger(value) && value > 0, '编号不正确')
  return value
}
export function bool(value) {
  check(typeof value === 'boolean', '请确认操作状态')
  return +value
}
export function str(value, max = 3000, required = true) {
  if (!required && value == null) return ''
  check(typeof value === 'string', '请填写必要信息')
  const s = value.trim()
  check(!required || s, '请填写必要信息')
  check(s.length <= max, '内容过长，最多允许 ' + max + ' 个字符')
  check(!s.includes('\x00'), '不支持的字符')
  return s
}
export function link(value) {
  const url = str(value, 2048, false)
  if (!url) return ''
  const parsed = URL.parse(url)
  check(
    /^https?:\/\//i.test(url) && !/[\s\\]/.test(url) && parsed && !parsed.username && !parsed.password,
    '请提供有效的 HTTP 或 HTTPS 链接',
  )
  return url
}
