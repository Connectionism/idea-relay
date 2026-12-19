import type { Seed, State } from './types'
export const brand = { name: '灵感接力', english: 'Idea Relay' }
export const templates: Seed[] = [
  {
    title: '碎片语音整理助手',
    summary: '把随口说下的灵感，整理成能搜索、能回顾的笔记。',
    category: 'AI 应用',
    tags: ['语音识别', '笔记'],
    description: '导入一段自己的语音，提取标题、摘要和待办。每一条摘要都可以跳回原始片段。',
    problem: '录音一多，就很难再找到那个好点子。',
    audience: '习惯用语音速记的创作者',
    outcome: '一段录音生成一页可编辑的笔记',
    criteria: '支持导入一分钟录音并生成带时间戳的摘要。\n可以按关键词搜索并导出笔记。',
  },
  {
    title: '把一本书变成互动地图',
    summary: '沿着人物、地点和事件，重新探索一本读过的书。',
    category: '教育学习',
    tags: ['阅读', '可视化'],
    description:
      '输入一段自己有权使用的文字，从中整理出人物和地点。点开地图上的地点，就能看见发生在那里的故事。',
    problem: '读长篇故事时，很容易忘记人物在哪里相遇。',
    audience: '读书会和长篇小说读者',
    outcome: '一张可交互的故事地图',
    criteria: '地图展示至少三个地点和对应原文。\n可选择人物查看行动路线。',
  },
  {
    title: '会提醒你休息的桌面搭子',
    summary: '像素小伙伴陪你专注，在合适的时机提醒你起身。',
    category: '效率工具',
    tags: ['桌面', '专注'],
    description: '在屏幕角落安放一只小伙伴，按本地计时切换工作与休息状态，提供安静的视觉提醒。',
    problem: '工作时忘记休息，又不喜欢突兀的闹钟。',
    audience: '长时间使用电脑的人',
    outcome: '低打扰的桌面计时工具',
    criteria: '可设置工作和休息时长。\n可暂停、继续并关闭提醒。',
  },
].map((t) => ({
  ...t,
  source: '基于站内创意示例改写',
  license: '',
  references: '',
  link: '',
  parentId: null,
  parentSubmissionId: null,
}))
export const byTime = (a: { createdAt: string }, b: { createdAt: string }) =>
  b.createdAt.localeCompare(a.createdAt)
export const published = (s: State) => s.ideas.filter((i) => !i.draft).sort(byTime)
export const userName = (s: State, id: number) => s.users.find((u) => u.id === id)?.name || '未显示'
export const day = (d: string) => new Date(d).toLocaleDateString('zh-CN')
export async function request<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Relay': '1' },
          body: JSON.stringify(body),
        },
  )
  if (!r.headers.get('content-type')?.includes('application/json')) throw Error('服务暂不可用，请稍后重试')
  const data = await r.json()
  if (!r.ok) throw Error(data.error || '操作失败，请重试')
  return data
}
