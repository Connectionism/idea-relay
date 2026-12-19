# 单机模块化架构

浏览器 React + TypeScript，Vite 生成静态资源，Node 24 HTTP 服务同源提供页面与 JSON，node:sqlite 保存本地数据。一次写入在单个同步事务中完成，异步密码派生在写锁外。无后台爬取、外部执行和模型调用。

|模块|职责|
|---|---|
|src/main.tsx、community.ts|哈希路由、状态刷新、品牌、示例、请求|
|src/Discover.tsx、Account.tsx|首页、广场、展厅、账户、个人空间、运营|
|src/Workflow.tsx|发布、预览、详情、成果、核验、演化|
|server/index.mjs、auth.mjs|回环监听、请求边界、静态资源、会话、限流|
|server/actions.mjs、validate.mjs|授权和状态转移、输入校验、署名与审计|
|server/state.mjs|读模型、可见性、指标及运营投影|
|server/db.mjs、migrations/|WAL、外键、按文件名排序的增量迁移和事务|

## 数据关系

users 合并资料，sessions 保存会话摘要。ideas 保存状态、当前 JSON 和上游 ID。versions 按创意与版本组成复合主键，claims 引用该键。每次提交产生 submissions 记录，可选指向同创意已核验父成果。reviews 对每次提交唯一，works 视图合成验收状态。contributions 与 logs 通过触发器防止更新或删除。favorites、reports 单独存储，精选到期时间内联在创意，分类与标签使用共享类型常量和 JSON 数组。新增迁移递增文件名前缀，不修改已安装迁移。

读写协议见 [API](API.md) 与 src/types.ts。匿名 GET /api/state 只含公开内容，已登录还可读取本人邮箱、收藏和草稿。页面切换、重新聚焦、操作完成时刷新。当前对小规模预览采用全量快照，大规模使用前拆分详情、分页、检索和指标聚合。所有日期存 ISO，界面使用浏览器本地时区。

V0.2.1 未更改接口或库结构。Start.tsx 在登录前仅持有内存表单，保存时走已有草稿 API。discovery.ts 为同一创意保留多个活动状态。Lineage.tsx 根据可见创意、成果、认领版本和核验记录迭代构造分支，隐藏或缺失来源不会穿透。FollowUp.tsx 使用当前账号权限显示待办。conversion.ts 为 Operations.tsx 与本机 server/report.mjs 共享转化计算。后一命令使用只读 SQLite 连接与一致性快照，不经过启动迁移模块。
