import { test, expect, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

test('发布创意：来源类型可被发现，误加的验收条件可删除（含删到 0 项）', async ({ page }, info) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-fix-'))
  const env = {
    ...process.env,
    DB_PATH: join(dir, 'fix.sqlite'),
    UPLOAD_DIR: join(dir, 'uploads'),
    PORT: '0',
    RELAY_ANTI_ABUSE: 'on',
    RELAY_RAPID_CLAIM_MS: '0',
  }
  const server = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const origin = String((await once(server.stdout, 'data'))[0]).trim()
  try {
    await page.goto(origin + '/')
    await button(page, '登录').click()
    await button(page, '还没有账号？注册').click()
    await field(page, '昵称').fill('修复验证')
    await field(page, '邮箱').fill('fix-check@example.invalid')
    await field(page, '密码').fill('local-test-only-123')
    await button(page, '注册并登录').click()
    await expect(page.locator('.name')).toHaveText('修复验证')

    await page.goto(origin + '/#/new')
    await field(page, '创意标题').fill('发布来源与验收条件修复验证')
    await field(page, '一句话介绍').fill('验证发布时能找到来源类型并能删除误加的验收条件')
    await field(page, '创意描述').fill('这是一段用于回归验证的创意描述，长度满足发布要求，并覆盖来源类型与验收条件删除两个问题。')
    const criterion = {
      输入: '输入示例',
      预期输出: '输出示例',
      判定方法: '对照示例检查',
      容忍范围: '不允许误差',
      所需证据: '截图',
    }
    const fillCriterion = async (index: number) => {
      await field(page, `验收条件${index}输入`).fill(criterion.输入)
      await field(page, `验收条件${index}预期输出`).fill(criterion.预期输出)
      await field(page, `验收条件${index}判定方法`).fill(criterion.判定方法)
      await field(page, `验收条件${index}容忍范围`).fill(criterion.容忍范围)
      await field(page, `验收条件${index}所需证据`).fill(criterion.所需证据)
    }
    await fillCriterion(1)
    await field(page, '分类').selectOption({ label: '效率工具' })
    await field(page, '使用许可').selectOption('MIT')

    // 误触“添加验收条件”后，可以删除多余的空条件。
    await button(page, '添加验收条件').click()
    await expect(field(page, '验收条件2输入')).toBeVisible()
    await button(page, '删除条件 2').click()
    await expect(field(page, '验收条件2输入')).toHaveCount(0)

    // 误删最后一项时，不再被“至少保留一项”的隐藏限制卡住。
    await button(page, '删除条件 1').click()
    await expect(page.getByText('还没有验收条件。发布前至少添加 1 项并写全五项。')).toBeVisible()
    await button(page, '添加验收条件').click()
    await fillCriterion(1)

    // 未选来源类型直接发布：自动展开并定位到“来源类型：原创、改编或重写”。
    await button(page, '发布创意').click()
    const originSelect = field(page, '来源类型')
    await expect(originSelect).toBeVisible()
    await expect(originSelect).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('details.wf-provenance')).toHaveAttribute('open', '')
    await expect(originSelect.locator('option').first()).toHaveText('请选择来源类型：原创、改编或重写')
    await page.screenshot({ path: info.outputPath('origin-revealed.png'), fullPage: true })

    // 发布预览里也可以直接补齐来源类型。
    await field(page, 'AI 辅助说明').fill('未使用 AI 生成内容')
    await button(page, '预览').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('在发布预览中选择来源类型')).toBeVisible()
    await dialog.getByLabel('在发布预览中选择来源类型').selectOption('original')
    await expect(dialog.locator('.wf-preview-fix')).toHaveCount(0)
    await dialog.getByRole('button', { name: '发布创意', exact: true }).click()
    await expect(page).toHaveURL(/idea\//)
  } finally {
    if (server.exitCode === null && !server.signalCode) {
      const exit = once(server, 'exit')
      server.kill()
      await exit
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
  }
})
