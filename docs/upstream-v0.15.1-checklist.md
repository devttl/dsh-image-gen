# 本地代码 vs 上游 v0.15.1 差异清单

> 旧版核对记录（基线 `07c8933`），部分统计与状态已过期。完整的 `v0.13.0–v0.15.1` 补漏核查见 [upstream-v0.13.0-v0.15.1-audit.md](./upstream-v0.13.0-v0.15.1-audit.md)。

- 本地：`integrate/video-backend` / `07c8933`（package `@devttl/dsh-image-gen` 0.0.9）
- 上游：tag `v0.15.1` / `ddc96a9`（package `dsh-image-gen` 0.15.1）
- 统计范围：`src/` 下的源码文件，比较时忽略 BOM 与 CRLF/LF 换行差异。

## 一、总体差异

| 类别 | 数量 |
|---|---:|
| 完全一致 | 82 |
| 内容有差异 | 87 |
| 仅本地存在 | 26 |
| 仅上游存在 | 41 |

## 二、功能对齐状态

### 已对齐

- [x] 设置页的视频渠道配置：渠道摘要卡、默认视频渠道选择、已配置/全部筛选、原生视频渠道 / OpenAI-compatible / ComfyUI 分组、行内编辑（Key、Endpoint、模型、工作流、高级参数、测试连接、清除 Key、保存）、新增/删除中转渠道。
- [x] 设置页的图片生成样式：图片渠道摘要卡、筛选与分组、provider 行首字母图标 + 名称/地址/模型副标题 + 状态徽标 + 展开箭头、云端生成超时字段、共享文件存储区。
- [x] OpenAI-compatible 分组头「让 AI 自动适配新渠道」（`AskAiCompatGroupHeader`）及引导面板。
- [x] 文件存储同时支持「图片保存到工作区」「视频保存到工作区」开关；宿主 `videoTarget()` 已按 `saveVideoToWorkspace` 决定是否写入工作区。
- [x] 宿主路由 `video-credential-copy`（复制图片 Key 到视频渠道）已注册。
- [x] `test-route` 支持 `{ action: 'video', sourceId }` 的只读视频渠道探测，并在 `src/index.ts` 注入 `resolveVideoKey`。
- [x] 视频工作台最近生成侧栏、展开按钮样式与图片工作台/无限画布对齐；视频表单控件样式已修复。

### 本地特有（上游 v0.15.1 没有）

- 设置页保留 4 个标签：图片生成 / 视频生成 / 通用设置 / 高级设置；上游只有图片生成 / 视频生成两个标签。
- 新增「通用设置」标签页，收纳「文件存储」与「界面」设置。
- 「高级设置」独立标签且无折叠；各 Provider 代理直接展示。
- 视频工作台增强：最近生成侧栏折叠/展开按钮、收藏标签页（收藏视频/收藏提示词/文件夹）、提示词收藏编辑/移动/使用/删除。
- 保留 `availableModels` 等额外 i18n 文案及 `generalSettingsTab` 多语言（中/英/法/俄）。
- 视频工作台样式通过组件内联 `<style>{VIDEO_STUDIO_STYLE}{VIDEO_BOARD_STYLE}</style>` 加载（上游在 `src/client/index.tsx` 全局追加）。
- 自定义渠道卡片为简化版 `custom-channel-card.tsx`（本地只额外补了 `AskAiCompatGroupHeader`）。

### 上游 v0.15.1 有、本地缺失或未接线

- [x] **可勾选模型管理**：已在 `9d19ec2` 落地，并在后续补齐自定义协议渠道跳过模型发现；包含 `imageModelsExcluded`、`openaiCompatExcludedModels`、实时发现排除、设置页标签列表、工作台/输入栏/工具默认模型解析与保存回滚。
- [x] **Studio 支持 ComfyUI 工作流**：已移植 `src/studio-comfyui.ts`，同步 `studio.ts`、`studio-route.ts`、`shared.ts`、`studio-view.tsx`、`studio-session.ts`、`multi-model-compare.ts` 的 ComfyUI 工作流选择、非阻塞连接探测、固定 seed 重跑、多模型对比与路由超时。
- [x] **ComfyUI 相关修复**：已在 `9d19ec2` 与 P1 落地，包含非阻塞连接探测、按模式选择工作流、seed 与参考图数量校验、无 `{{seed}}` 工作流不报告/使用 seed。
- [ ] **React Flow 画布体系**：本地保留 Fabric.js 画布（`src/client/tl/*`）；上游已有 `src/client/canvas/*`（canvas 节点、section、批量生成、影片合成、工作流节点、导出、Quick Add、同步、箭头标注 `canvas-arrow.ts`、文本标签、本地插图、胶囊/主题样式等）及 `src/canvas-mutations*.ts`。
- [ ] **Studio 侧修复**：DSH 0.4 工作区环境解析、会话视图内画廊尺寸（#253）；灵感分类跳转跳过中间缩略图（#250/#251）。
- [x] **视频方案（plan_video）接线**：`src/index.ts` 已注册 `createVideoPlans` / `registerPlanTool` 并传入 `videoStudioHandler`；客户端已注册 `videoPlanDefinition` / `VideoPlanCard` 及视频工具结果行。
- [x] **视频系统提示词上下文**：已接入 `dsh-image-gen:video` prompt context，按是否存在视频方案工具切换提示文案。
- [x] **自定义渠道工具**：已调用 `registerCustomChannelTool(ctx)`，并在 `src/client/index.tsx` 注册 `customChannelProposalDefinition` / `CustomChannelProposalCard`；同时同步完整版 `custom-channel-tool.ts`、`custom-channel-card.tsx` 与 `custom-image-protocol.ts`。
- [x] **自定义渠道 live-test 路由**：已在 `shared.ts` 导出常量并在 `src/index.ts` 注册 `CUSTOM_CHANNEL_LIVE_TEST_ROUTE` / `handleCustomChannelLiveTest`。
- [x] **服务端图库**：已移植 `src/gallery-route.ts`、`src/gallery-store.ts`，注册 `GALLERY_ROUTE`，并在客户端补齐图库镜像推送/拉取与删除墓碑同步。
- [x] **角色参考库**：已移植 `src/character-reference*.ts`、角色数据（6 个 JSON 及打包复制脚本）、`src/client/character-reference-*.ts*`；灵感页新增「角色制作」标签，支持人像/服装/姿势配方、收藏、生成角色 Prompt，并带入工作台多参考图或当前会话草稿；灵感路由新增角色目录与图片代理端点。
- [ ] **画布变更队列**：`src/canvas-mutations-route.ts` / `CANVAS_MUTATIONS_ROUTE` 未移植。
- [ ] **其余源码差异**：`src/index.ts`、`src/shared.ts`、`src/config.ts`、`src/comfyui*.ts`、`video-*.ts`、`provider-pill.tsx`、`plugin-style.ts`、`studio-*.tsx` 等 87 个文件与上游存在内容差异；测试文件也缺少上游新增部分。

## 三、src/ 仅上游存在（41 个）

- `src/canvas-mutations-route.ts`
- `src/canvas-mutations.ts`
- `src/canvas-storyboard.ts`
- `src/character-reference-contract.ts`
- `src/character-reference.ts`
- `src/character-reference/data/costume-anime-zh.json`
- `src/character-reference/data/costume-gia-anime-zh.json`
- `src/character-reference/data/costume-shisei-zh.json`
- `src/character-reference/data/costume-zh.json`
- `src/character-reference/data/portrait-zh.json`
- `src/character-reference/data/pose-zh.json`
- `src/client/canvas/canvas-arrow.ts`
- `src/client/canvas/canvas-batch-modal.tsx`
- `src/client/canvas/canvas-batch-runner.ts`
- `src/client/canvas/canvas-capsule.tsx`
- `src/client/canvas/canvas-erase-overlay.tsx`
- `src/client/canvas/canvas-export.ts`
- `src/client/canvas/canvas-film-modal.tsx`
- `src/client/canvas/canvas-image-picker.tsx`
- `src/client/canvas/canvas-layout.ts`
- `src/client/canvas/canvas-lineage.ts`
- `src/client/canvas/canvas-mask-jobs.ts`
- `src/client/canvas/canvas-mutation-applier.ts`
- `src/client/canvas/canvas-nodes.tsx`
- `src/client/canvas/canvas-quick-add.tsx`
- `src/client/canvas/canvas-section-node.tsx`
- `src/client/canvas/canvas-sections.ts`
- `src/client/canvas/canvas-storage.ts`
- `src/client/canvas/canvas-stroke.ts`
- `src/client/canvas/canvas-sync.ts`
- `src/client/canvas/canvas-theme-css.ts`
- `src/client/canvas/canvas-types.ts`
- `src/client/canvas/canvas-workflow-nodes.tsx`
- `src/client/canvas/rf-css.ts`
- `src/client/canvas/studio-canvas.tsx`
- `src/client/character-reference-cache.ts`
- `src/client/character-reference-catalog.ts`
- `src/client/character-reference-view.tsx`
- `src/gallery-route.ts`
- `src/gallery-store.ts`
- `src/studio-comfyui.ts`

## 四、src/ 仅本地存在（26 个）

- `src/client/canvas-only-view.tsx`
- `src/client/entry-visibility.ts`
- `src/client/project-groups.ts`
- `src/client/provider-pill-style.ts`
- `src/client/style-sheets.ts`
- `src/client/tl/canvas-asset-store.ts`
- `src/client/tl/canvas-context-menu.tsx`
- `src/client/tl/canvas-css.ts`
- `src/client/tl/canvas-erase.tsx`
- `src/client/tl/canvas-model.ts`
- `src/client/tl/canvas-persistence.ts`
- `src/client/tl/canvas-selection-overlay.ts`
- `src/client/tl/canvas-selection.ts`
- `src/client/tl/canvas-sync.ts`
- `src/client/tl/css-supports-shim.ts`
- `src/client/tl/fabric-editor.tsx`
- `src/client/tl/image-alpha-bounds.ts`
- `src/client/tl/psd-export.ts`
- `src/client/tl/studio-canvas-gate.tsx`
- `src/client/tl/studio-tl-canvas.tsx`
- `src/client/tl/tl-brand-theme.ts`
- `src/client/tl/tl-brand-tokens.ts`
- `src/client/tl/tl-css.ts`
- `src/client/tl/tl-theme-css.ts`
- `src/client/ui-preferences.ts`
- `src/client/version-check.ts`

## 五、src/ 内容有差异（87 个）

- `src/canvas-state-route.ts`
- `src/canvas-state.ts`
- `src/canvas-tools.ts`
- `src/capabilities.ts`
- `src/channel-model-discovery.ts`
- `src/client/browser-image-utils.ts`
- `src/client/canvas/canvas-video-workflow.ts`
- `src/client/conversation-image-revisions.ts`
- `src/client/conversation-regenerate.ts`
- `src/client/custom-channel-card.tsx`
- `src/client/gallery-card.tsx`
- `src/client/gallery-i18n.ts`
- `src/client/gallery-media.ts`
- `src/client/gallery-store.ts`
- `src/client/gallery-thumbs.ts`
- `src/client/gallery-view.tsx`
- `src/client/gif-card.tsx`
- `src/client/gif-edit.tsx`
- `src/client/gif-gallery.tsx`
- `src/client/gif-i18n.ts`
- `src/client/gif-menus.tsx`
- `src/client/image-ref.ts`
- `src/client/image-result-node.ts`
- `src/client/image-result-view.tsx`
- `src/client/index.tsx`
- `src/client/inspiration-style.ts`
- `src/client/inspiration-view.tsx`
- `src/client/locales/gallery-fr.ts`
- `src/client/locales/gallery-ru.ts`
- `src/client/locales/plugin-fr.ts`
- `src/client/locales/plugin-ru.ts`
- `src/client/locales/studio-fr.ts`
- `src/client/locales/studio-ru.ts`
- `src/client/mask-edit.ts`
- `src/client/multi-model-compare.ts`
- `src/client/plugin-i18n.ts`
- `src/client/plugin-style.ts`
- `src/client/provider-pill.tsx`
- `src/client/session-activity.ts`
- `src/client/slots-service.d.ts`
- `src/client/studio-helpers.tsx`
- `src/client/studio-i18n.ts`
- `src/client/studio-session.ts`
- `src/client/studio-shortcut.tsx`
- `src/client/studio-style.ts`
- `src/client/studio-view.tsx`
- `src/client/tl/conversation-landings.ts`
- `src/client/tl/gallery-canvas-button.tsx`
- `src/client/tl/gallery-image-transfer.ts`
- `src/client/tl/tl-canvas-bridge.ts`
- `src/client/video-plan-card.tsx`
- `src/client/video-studio-style.ts`
- `src/client/video-studio.tsx`
- `src/client/watermark-control.tsx`
- `src/comfyui-workflow.ts`
- `src/comfyui.ts`
- `src/config.ts`
- `src/custom-channel-tool.ts`
- `src/custom-image-protocol.ts`
- `src/dsh-home.ts`
- `src/image-route.ts`
- `src/image-tool-context.ts`
- `src/index.ts`
- `src/inspiration-route.ts`
- `src/openai-compatible.ts`
- `src/openai-output.ts`
- `src/ratio-labels.ts`
- `src/request-cache.ts`
- `src/seedream.ts`
- `src/shared.ts`
- `src/storage-stats.ts`
- `src/studio-route.ts`
- `src/studio.ts`
- `src/subscription.ts`
- `src/subscription/manager.ts`
- `src/subscription/vendors/codex.ts`
- `src/test-route.ts`
- `src/vault-registry.ts`
- `src/vault-store.ts`
- `src/video-plans.ts`
- `src/video-studio-route.ts`
- `src/video-tools.ts`
- `src/watermark.ts`
- `src/web-route.ts`
- `src/workspace-save.ts`
- `src/zip-progress.ts`
- `src/zip-route.ts`

## 六、src/ 完全一致（82 个）

- `src/baoyu-compose.ts`
- `src/canvas-asset-route.ts`
- `src/client/datalist-scroll-fix.ts`
- `src/client/frame-grab.ts`
- `src/client/gallery-batch-bar.ts`
- `src/client/gallery-format.ts`
- `src/client/gallery-merge.ts`
- `src/client/gallery-sync.ts`
- `src/client/gif-comments.tsx`
- `src/client/gif-controls.tsx`
- `src/client/gif-filmstrip.tsx`
- `src/client/gif-player.tsx`
- `src/client/gif-sheet.ts`
- `src/client/gif-style.ts`
- `src/client/image-cache.ts`
- `src/client/inspiration-catalog-cache.ts`
- `src/client/inspiration-image-cache.ts`
- `src/client/locale-language.ts`
- `src/client/locales/gif-fr.ts`
- `src/client/locales/gif-ru.ts`
- `src/client/mask-composite.ts`
- `src/client/output-settings.ts`
- `src/client/png-encode.ts`
- `src/client/settings-state.ts`
- `src/client/settings-write.ts`
- `src/client/video-board-style.ts`
- `src/client/video-board.tsx`
- `src/client/video-studio-state.ts`
- `src/client/video-view.tsx`
- `src/credentials.ts`
- `src/custom-video-protocol.ts`
- `src/dashscope.ts`
- `src/deliverables.ts`
- `src/fetch-diagnostics.ts`
- `src/generation-timeout.ts`
- `src/gif-info.ts`
- `src/google.ts`
- `src/import-route.ts`
- `src/inspiration.ts`
- `src/inspiration/data/awesome-gpt-image-2.json`
- `src/inspiration/data/awesome-gpt-image-2.version.txt`
- `src/inspiration/data/baoyu-compose.json`
- `src/inspiration/data/handraw-style.json`
- `src/multipart.ts`
- `src/provider-transport.ts`
- `src/proxy-settings.ts`
- `src/public-image-download.ts`
- `src/redact.ts`
- `src/reference-image.ts`
- `src/seedream-layers.ts`
- `src/settings-health.ts`
- `src/subscription/blob.ts`
- `src/subscription/loopback.ts`
- `src/subscription/oauth.ts`
- `src/subscription/subscription-route.ts`
- `src/subscription/vendors/antigravity.ts`
- `src/subscription/vendors/grok.ts`
- `src/system-prompt-service.d.ts`
- `src/thumb-route.ts`
- `src/ui-language.ts`
- `src/undici-deep.d.ts`
- `src/vault-route.ts`
- `src/video-api.ts`
- `src/video-capabilities.ts`
- `src/video-comfyui.ts`
- `src/video-config.ts`
- `src/video-credential-route.ts`
- `src/video-film.ts`
- `src/video-kling.ts`
- `src/video-lint.ts`
- `src/video-mp4.ts`
- `src/video-omni.ts`
- `src/video-pending.ts`
- `src/video-plan.ts`
- `src/video-reference.ts`
- `src/video-remux.ts`
- `src/video-seedance.ts`
- `src/video-sources.ts`
- `src/video-store.ts`
- `src/video-wan.ts`
- `src/xai-params.ts`
- `src/zip-stream.ts`

## 七、建议的后续优先级

1. **P0（改动小、收益直接）** — 状态：已完成（未提交改动，待提交）：
   - [x] 同步模型排除选择相关修改：`config.ts`、`shared.ts`、`channel-model-discovery.ts`、设置页 `index.tsx`、`plugin-style.ts`、i18n/locale；另外同步了 `studio.ts`（工作台有效默认模型与可选列表）、`image-tool-context.ts` / `index.ts`（工具默认模型与中转通道模型选择）、`custom-channel-card.tsx`（保留已排除模型）、`test-route.ts`（中转 otherModels 与探测响应校验）、`workspace-save.ts`（DSH 0.4 工作区解析）。
   - [x] 同步 ComfyUI 相关修复：`comfyui-workflow.ts`、`comfyui.ts`、`provider-pill.tsx`、`mask-edit.ts`、`video-tools.ts`、`video-studio-route.ts`、`video-plans.ts`、studio i18n/locale。
   - [x] 额外补齐本地分支遗漏的上游能力：ChatGPT 订阅通过 `edit_image` 将参考图生成为 GIF（`index.ts`、`subscription.ts`、`subscription/manager.ts`、`openai-output.ts` 及对应测试）。
   - 说明：以上统计与文件清单为 `07c8933` 基线快照，P0 改动尚未提交，提交后再更新差异列表。
2. **P1（功能补齐）** — 状态：已完成（未提交改动，待提交）：
   - [x] 接线 `plan_video`、`VideoPlanCard`、视频系统提示词；
   - [x] 注册 `registerCustomChannelTool`、提案卡片、`CUSTOM_CHANNEL_LIVE_TEST_ROUTE`；
   - [x] 移植 `studio-comfyui.ts` 及 Studio/多模型对比的 ComfyUI 工作流支持；
   - [x] `gallery-route.ts` / `gallery-store.ts` 服务端图库与客户端镜像同步。
3. **P2（架构级）**：React Flow 画布 / Canvas sections / 箭头与文本工具 / 角色参考库 / canvas mutations 队列（需先决定保留 Fabric 还是整体迁移）。
4. **收尾**：迁移上游新增测试；清理本地过期断言（`workbench-style.spec.ts` 11 个、`video-film.spec.ts` 3 个当前失败）；评估设置页 4 标签 vs 上游 2 标签的取舍。
