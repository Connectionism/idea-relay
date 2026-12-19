# 官方 Agent API 与自动化规则

平台不禁止智能体协助，但把自动化分成两类：

- **平台授权自动化**：用户登录后在「个人页 → 官方 Agent API」创建令牌，智能体携带令牌调用 `/api/agent/*`。操作可审计、可限速、可撤销，自动标注「由智能体代为操作」。
- **外部私自自动化**：浏览器里的 AI 助手、脚本、自动点击工具。不会仅因 UA 或速度快就封号；会限速并记风险事件供人工复核，秒抢和批量占坑仍会被拦截。检测到应标注而未标注的机器人特征会降权/限速并提示改用官方 API。

## 令牌

- 必须由本人在已登录的站点会话里创建：`POST /api/agent-token`，JSON `{label:"我的发布助手", scopes:["publish","claim","checkin"]}`（正常请求需带同源 Cookie、Origin、X-Relay:1）。
- 明文 `ir_agent_...` 只在创建响应返回一次；数据库仅存 SHA-256。页面和审计不显示哈希明文，令牌不能找回，只能撤销重建。
- 每个账号最多 3 个有效令牌；可随时 `POST /api/agent-token-revoke {id}` 撤销。账号冻结、停用或令牌撤销后立即拒绝。
- 令牌权限按最小范围授予：`publish` 发布、`claim` 认领、`checkin` 更新进度。

## 调用

```bash
TOKEN=ir_agent_你的令牌
BASE=http://127.0.0.1:4173

# 代为发布（字段与人工发布一致；仍受账号发布限额、冷却和内容质量校验）
curl -X POST "$BASE/api/agent/idea" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"kind":"idea","title":"智能体整理的测试需求","summary":"一句话说明为谁解决什么问题","description":"写清使用场景、现状、期望效果，不少于二十个字。","category":"效率工具","criteria":[{"input":"样例输入","expected":"预期输出","method":"核对方法","tolerance":"不允许误差","requiredEvidence":"截图"}],"license":"MIT","origin":"original","aiDisclosure":"由智能体辅助整理并已由本人确认","draft":false}'

# 代为认领（须写清计划、预计天数、自测方式）
curl -X POST "$BASE/api/agent/claim" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ideaId":1,"plan":"先复现问题再给出补丁并逐项自测","etaDays":3,"testPlan":"按验收条件逐项验证并保存截图与日志"}'

# 更新进度日志（至少 5 个字）
curl -X POST "$BASE/api/agent/claim-checkin" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"id":1,"note":"已完成复现，正在补充跨屏截图，下一步提交交付包"}'
```

`/api/agent/*` 不接受 Cookie 代替令牌，不要求 Origin/X-Relay；成功响应形如 `{id, automated:true, agent:"令牌名称"}`；缺少/伪造/撤销令牌返回 401，越权 scope 返回 403，限流/并发超限返回 429。人工复核关键节点（验收、争议、未来付款确认）不能由 Agent API 代办；官方 API 目前只开放发布、认领、更新进度三类写操作。

## 限速与并发

- 每个令牌 60 次请求/分钟；同一账号同时进行的官方 API 请求最多 2 个，超出返回 429，防止「一人开一群智能体」。
- 秒抢：创意发布后 3 秒内被非作者认领会被拦截并记录 `rapid_claim` 风险事件（官方令牌同样受限；时间窗由 RELAY_RAPID_CLAIM_MS 配置）。
- 账号四层限制详见 docs/规则_交付与反滥用.md；令牌不会豁免账号层配额。

## 审计与申诉

- 发布 payload、claims、claim_updates 留有 `agentAssisted/automationSource/agentLabel` 或 `viaAgent/agentLabel`；logs 记录「官方 Agent API：动作（令牌 #id 名称）」及创建/撤销令牌。
- 被限速、限权、冻结时可登录个人页查看原因、账号状态与违约次数，提交申诉；运营在 `#/admin → 申诉` 人工复核，可恢复为普通新账号额度。不会因一次正常 AI 助手操作自动永久封号。

## 测试开关（仅测试夹具使用）

`RELAY_ANTI_ABUSE=off` 仅用于既有自动化夹具跳过新增配额以保持回归稳定；生产默认没有该变量即全部启用。独立 `tests/r1.test.mjs`、`tests/r1-ui.spec.ts` 在强制开启状态下覆盖上传、授权、认领承诺、超时释放、四层限制、官方 Agent API、令牌撤销与运营台数据。
