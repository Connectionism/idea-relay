# 灵感接力 · Idea Relay

**让好点子第一次被认真做完的地方。**

灵感接力是一个可本地运行的开源创意协作社区：发起人写清没做完的需求、卡点和可检查的验收标准；实现者认领并交付带证据的成果；核验者逐项复核；通过后的成果还能被授权引用、继续再创作，留下看得见的演化关系。

> **[在线体验站](https://a.tail219f9b.ts.net/)** · 公开测试环境，只有测试数据，验证码直接回显。请勿填写真实邮箱、密码或私人材料；演示站可能随时下线。

![灵感接力首页](docs/assets/home.png)

## 为什么是它

让 AI 写代码、做原型越来越容易之后，协作的短板反而更明显：需求只有一句模糊描述，交付只有一句“做好了”，验收靠感觉，好点子做完一次就沉底。

灵感接力不试图替代聊天或代码托管，而是把「需求 → 认领 → 交付 → 核验 → 再创作」每一步变成可检查的记录。

## 核心能力

- **结构化发布**：先写一句话想法，再补分类、许可、结构化验收条件（输入、预期、方法、容差、所需证据）。许可只能从 CC-BY-4.0、MIT、Apache-2.0、AGPL-3.0 中选择。
- **承诺制认领**：认领时要写实现计划、预计周期和自测方式；至少每 72 小时更新一次进度，超时自动释放并记违约，避免“占坑不做”。
- **交付有证据**：每个验收条件逐项填写自测结果与证据；新交付必须有附件或演示/仓库链接。附件只保存、不执行、不解压，按 SHA-256 记录完整性；ZIP 会检查路径穿越、加密和超高压缩比。
- **受保护材料**：新交付默认只对实现者、发起人、获指派核验者和运营可见。源码附件不会因认领自动开放，发起人逐人授权、可随时撤销。
- **两种验收分开**：发起人验收显示为「发起人已接受」；只有无利益冲突的独立核验通过才可能计入 VIB，禁止实现者自审。
- **创意演化**：从已通过成果或已有创意出发继续再创作，系统记录衍生关系与贡献。
- **官方 Agent API**：登录后创建带 scope 的令牌，AI Agent 可代为发布、认领、更新进度；令牌可撤销、有速率和并发限制，操作自动标注并留审计。验收与争议仍须真人确认。
- **反滥用与申诉**：新账号、可信、受限、冻结四档配额，秒抢拦截、风险事件记录和人工申诉通道。

## 快速开始

需要 **Node.js 24+**（开发与测试使用 24.22.0）。

```sh
npm ci
npm run build
npm start      # http://127.0.0.1:4173 ，社区库 data/relay.sqlite
```

想用隔离的体验库：

```sh
npm run trial                      # http://127.0.0.1:4175 ，测试数据在 data/trial.sqlite
RELAY_SHOW_CODES=1 npm run trial   # 本机调试时直接回显验证码（PowerShell 用 $env:RELAY_SHOW_CODES='1'）
```

Windows 用户也可直接双击 `start.cmd` 或 `trial.cmd`：首次会自动安装依赖并构建，保持命令窗口打开，Ctrl+C 停止。

其他命令：

| 命令 | 作用 |
|---|---|
| `npm run dev` | Vite 开发服务器（热更新，`/api` 代理到 4173） |
| `npm test` | Node 内置测试运行器：接口、权限、风控与升级回归 |
| `npm run e2e` | Playwright 浏览器回归，默认使用本机 Edge；可用 `BROWSER_CHANNEL` 指定浏览器通道 |

体验区有黄色提示，账号、会话和数据库与社区库完全分开，且无默认管理员。需要管理员权限时，在对应数据库先注册专用账号，再用本机命令授权（把示例邮箱换成自己的）：

```powershell
node server/admin.mjs grant operator@example.invalid
# 体验库：先执行 $env:DB_PATH='data/trial.sqlite' 再运行上一条
```

## 配置

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `4173` | 监听端口（只绑定回环地址） |
| `DB_PATH` | `data/relay.sqlite` | SQLite 数据库文件 |
| `UPLOAD_DIR` | `data/uploads` | 附件存储目录，随机文件名，不在静态目录内 |
| `RELAY_ANTI_ABUSE` | 开启 | 设为 `off` 仅用于旧自动化夹具跳过新增配额 |
| `RELAY_RAPID_CLAIM_MS` | `3000` | 秒抢判定窗口 |
| `RELAY_CHECKIN_GRACE_HOURS` | `72` | 认领签到宽限 |
| `RELAY_SHOW_CODES` | 关闭 | 设为 `1` 时在接口响应中回显验证码，仅限本地调试 |
| `RELAY_PUBLIC_HOST` | 未设置 | 公开体验模式的主机名（当前实现仅接受 `*.ts.net`），会关闭管理接口并使用独立会话 |

验证码默认写入 `data/mail-outbox.log` 或返回给调试调用；**当前版本没有接入真实邮件发送**。

## 架构

React + TypeScript + Vite 生成静态前端，Node.js 原生 HTTP 服务同源提供页面与 JSON API，`node:sqlite` 持久化。单进程、单机、本地优先：不调用任何大模型、不抓取外链、不执行用户代码、不接入付费或第三方账号服务。

- [架构说明](docs/ARCHITECTURE.md)
- [HTTP API](docs/API.md)
- [官方 Agent API](docs/AGENT_API.md)
- [交付可信、受保护材料与反滥用规则](docs/规则_交付与反滥用.md)
- [权限与安全](docs/SECURITY.md)

## 当前边界

这个项目处于早期阶段，适合本地试用、小范围体验和二次开发：

- 面向单机小规模使用；生产部署需要的 TLS、独立域名、反向代理、邮件、多实例限流、监控告警与备份灾备需由部署者自行补齐。
- 系统保存并展示核验记录，但不能自动证明外部证据真伪；身份、独立性和使用证据仍需人工核实。
- 尚未实现真实 SMTP、支付/托管/分账、GitHub OAuth、设备指纹、自动查重或许可证扫描、代码沙箱执行，以及完整的隐私政策和正式法律文本。
- 公开体验模式目前只提供测试注册，统计默认排除体验数据。

## 参与

欢迎 issue 和 pull request：报告问题、改进文档，或者直接去体验站认领一个你关心的想法。提交代码前请先跑 `npm test` 和 `npm run build`。

## License

[GNU Affero General Public License v3.0](LICENSE) © 2026 cza311

你可以自由使用、修改、分发和商用本软件。如果你修改了本软件并通过网站或其他网络服务向他人提供，必须按 AGPL-3.0 向这些用户提供对应的源代码。需要例外授权的话，请先通过 issue 联系维护者。

---

**English TL;DR** — Idea Relay is an open-source, local-first community for turning half-finished ideas into completed, verified work. Founders publish a structured acceptance checklist and license; builders claim with a plan and deliver evidence; independent reviewers verify item by item; approved work can seed new derivatives. It runs on Node.js 24 + SQLite with a React/Vite frontend, ships with an auditable Agent API for AI assistants, and needs no external AI, payment or email services.
