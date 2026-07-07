# 候选 A：MVP 隐私防指纹扩展开发 Spec

状态：Draft  
负责人：Spec subagent A  
日期：2026-07-06  
取向：MVP 优先、最小权限、快速交付  

## Assumptions

- 这是一个从头实现的 Chrome MV3 扩展，不复制被审查仓库代码。
- 产品定位是透明的隐私研究与防指纹工具，不服务于规避 anti-sybil、绕过风控、批量账号、自动化欺诈或反检测。
- MVP 只覆盖 Canvas 与 WebGL。Audio、Navigator、字体、媒体设备、时区、语言、WebRTC、网络层等全部后置。
- MVP 接受“可被页面观察到扩展在做保护”的现实，不把不可检测作为目标。
- 技术基线以 Chrome MV3 为准。Chrome 文档当前支持内容脚本 `world`、`document_start`、动态注册内容脚本和 `scripting` 权限；实现前仍需用当时 Chrome Stable 做一次 API smoke test。

## Problem & Why now

浏览器指纹脚本可以通过 Canvas、WebGL、Audio、Navigator 等接口组合出高熵标识。用户想要一个类似 `browser-fingerprint-shuffler` 的防护扩展，但审查过的仓库虽然没有发现后门、外联或恶意 payload，却把多个高风险设计放在一起：全站注入、page-world WebGL patch 容易暴露实现细节、`web_accessible_resources` 对 `all_urls` 开放、`postMessage("*")` 形成 WebGL oracle、seed 通过 dataset 暴露，以及部分 patch 可能只在 content-script 隔离世界生效，真实页面读到的仍是原值。

现在应当做一个干净、可解释、权限最少的 MVP。第一版只解决最高频的 Canvas/WebGL 暴露面，并把安全边界写进架构：无后端、无云同步、无远程规则、无页面消息通道、无 seed 暴露、无“反检测”承诺。

## Success metrics

1. 权限面：`manifest.json` 只声明 `storage`、`scripting`、`optional_host_permissions` 中的 `http://*/*` 与 `https://*/*`；不声明 `tabs`、`webRequest`、`declarativeNetRequest`、`web_accessible_resources`、远程代码或网络权限。
2. 生效性：在本地测试页中，页面主世界脚本直接调用 Canvas/WebGL 读数时，保护逻辑对 Canvas 指纹型读回与 WebGL debug renderer 信息生效。
3. 可控性：新安装后默认不注入任何网站；用户在 options page 明确授权后才注册内容脚本；撤销授权或关闭保护后，刷新页面恢复原生行为。
4. 隐私性：扩展运行期间不向任何外部域名发请求；不把 seed、policy、内部状态写入 DOM dataset、全局变量、URL、localStorage 或页面可读消息。
5. 兼容性：手动 smoke test 的 20 个常见站点中，无页面白屏、主流程崩溃或明显交互阻断；如某站点受影响，用户可以在 options page 禁用该站点并在刷新后恢复。

## Scope: in / out

### In

- Chrome MV3 扩展。
- TypeScript 实现，优先简单构建链：Vite + Vitest + Playwright。
- 动态注册 `world: "MAIN"` 的内容脚本，`runAt: "document_start"`。
- Canvas 保护：`toDataURL`、`toBlob`、`getImageData`、`OffscreenCanvas.convertToBlob` 的保守归一化或阻断。
- WebGL 保护：`webgl`/`webgl2` 上下文包装、debug renderer 信息屏蔽、少量高熵参数粗粒度归一化、指纹型 `readPixels` 读回阻断。
- Minimal options page：全局启用/关闭、请求/撤销站点权限、站点排除列表、严格/兼容模式、重置本地设置。
- 本地测试页与自动化测试。
- 明确的安全审查 gate 与 Chrome Web Store 发布前检查。

### Out

- 后端服务、账号系统、云同步、远程配置、远程规则列表。
- Firefox、Safari、Edge 专项兼容。
- Audio、Navigator、WebRTC、字体枚举、媒体设备、Battery、Performance、Timezone、Locale 等保护。
- 真实设备画像模拟、大规模 profile 池、按站点自适应伪装、反风控策略、反自动化策略。
- 隐藏扩展痕迹、修补 `Function.prototype.toString`、伪造原生源码字符串、绕过检测脚本。
- 注入第三方脚本或从 CDN 加载代码。
- 复制或移植被审查仓库的实现。

## Verified current state / lessons from audited repo

来源：已完成的逆向与安全审查结论，验证日期为 2026-07-06。

| Area | Audited repo current state | Lesson for MVP A |
|------|----------------------------|------------------|
| Extension model | Chrome MV3 扩展 | 继续使用 MV3，避免复杂跨浏览器抽象 |
| Protection model | storage salt + per-origin seed 扰动 Canvas/WebGL/Audio/Navigator | MVP 不做 seed 扰动，先做可解释的归一化/阻断，减少 secret 传递面 |
| Security review | 未发现后门、外联、恶意 payload | 不把原仓库等同恶意，但也不继承其架构弱点 |
| Injection | 全站注入 | MVP 默认不注入；用户授权 host 后动态注册；支持站点排除 |
| WebGL patch | page-world patch 高度可检测 | 接受可观察性，不承诺 stealth；禁止为“不可检测”而增加攻击性代码 |
| Resources | `web_accessible_resources` 对 `all_urls` 开放 | MVP 不声明 WAR；动态注册内容脚本文件不暴露给页面脚本加载 |
| Messaging | `postMessage("*")` WebGL oracle | MVP 不做 page-to-extension 消息通道；MAIN world 脚本不依赖页面消息 |
| Seed exposure | seed 通过 dataset 暴露 | MVP 不把任何 secret 写入 DOM、dataset、全局变量或页面 storage |
| Isolated world risk | Canvas/Audio/Navigator 可能只改隔离世界，真实页面不生效 | 保护代码必须在 MAIN world 执行，并用页面脚本验证 |

Chrome 官方文档确认点：

- `content_scripts` 支持 `world`、`run_at`、`all_frames` 等字段。
- 内容脚本可静态、动态或程序化注入；动态注册适合“不是始终注入已知 host”的场景。
- 使用 `chrome.scripting` 需要 `scripting` 权限以及 host permission 或 `activeTab` 临时权限。

## User stories, Given/When/Then

### Story 1: 用户启用保护

Given 用户刚安装扩展，尚未授予任何站点权限  
When 用户在 options page 点击“启用保护”并批准 `http://*/*`、`https://*/*` optional host permission  
Then 扩展注册 MAIN world 内容脚本，并在后续页面加载时保护 Canvas/WebGL 指纹读数  

### Story 2: 用户撤销保护

Given 用户已启用全局保护  
When 用户在 options page 关闭保护  
Then service worker 注销动态内容脚本，刷新后的页面不再被 patch  

### Story 3: 用户排除某个站点

Given 某个站点因 Canvas 或 WebGL 保护出现兼容问题  
When 用户把该 origin 加入排除列表并刷新页面  
Then 该 origin 不再注册保护脚本，其它已授权站点仍继续保护  

### Story 4: 研究者验证无外联

Given 研究者加载 unpacked extension 并打开测试页  
When 研究者观察 DevTools Network 与扩展 service worker 日志  
Then 扩展不向任何外部 URL 发请求，不加载远程代码，不上传页面数据  

### Story 5: 开发者验证 MAIN world 生效

Given 测试页在普通页面脚本中调用 Canvas/WebGL API  
When 扩展保护已开启且页面重新加载  
Then 页面脚本读到的是 MVP 定义的归一化/阻断结果，而不是未保护的原始设备高熵值  

## Proposed MVP architecture

### High-level design

```text
extension/
  manifest.json
  src/
    background/
      service-worker.ts
      content-registration.ts
    content/
      main-world.ts
    protection/
      canvas.ts
      webgl.ts
      guards.ts
      policy.ts
      webgl-baseline.ts
    options/
      index.html
      options.ts
      options.css
    shared/
      storage.ts
      origins.ts
      constants.ts
  tests/
    fixtures/
      fingerprint-page.html
      webgl-page.html
    unit/
      canvas.test.ts
      webgl.test.ts
      origins.test.ts
    e2e/
      extension.spec.ts
```

### Runtime flow

1. 新安装默认不注册保护脚本。
2. Options page 调用 `chrome.permissions.request({ origins: ["http://*/*", "https://*/*"] })`。
3. 用户批准后，`src/background/content-registration.ts` 注册动态内容脚本：
   - `id: "privacy-protection-main-world"`
   - `js: ["content/main-world.js"]`
   - `matches: ["http://*/*", "https://*/*"]`
   - `excludeMatches`: 来自用户站点排除列表
   - `allFrames: true`
   - `matchAboutBlank: false`
   - `matchOriginAsFallback: false`
   - `runAt: "document_start"`
   - `world: "MAIN"`
4. `main-world.ts` 在页面主世界执行，安装 Canvas/WebGL wrapper。
5. MAIN world 代码不读取 extension storage、不接收页面消息、不暴露配置对象。是否注入由 background 动态注册决定。
6. 用户关闭保护或撤销权限时，background 注销内容脚本；已经加载的页面在刷新后恢复。

### Why dynamic MAIN world over static all-sites injection

- 默认不申请全站 host 权限，符合最小权限。
- 用户同意后才获得 host 注入能力，Chrome 权限提示更透明。
- MAIN world 解决隔离世界 patch 不影响真实页面的问题。
- 不需要 `web_accessible_resources`、DOM script tag、dataset seed 或 `postMessage("*")`。
- 代价是 background 注册逻辑比静态 manifest 多一点，但仍是 MVP 可承受复杂度。

## Implementation details with concrete files and module boundaries

### `manifest.json`

职责：

- 声明 MV3、service worker、options page、action title。
- 只保留最小权限。

建议内容边界：

```json
{
  "manifest_version": 3,
  "name": "Surface Guard",
  "version": "0.1.0",
  "permissions": ["storage", "scripting"],
  "optional_host_permissions": ["http://*/*", "https://*/*"],
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "options_page": "options/index.html",
  "action": {
    "default_title": "Surface Guard"
  },
  "minimum_chrome_version": "111"
}
```

明确禁止：

- 不加 `host_permissions` 默认全站授权。
- 不加 `web_accessible_resources`。
- 不加 `externally_connectable`。
- 不加 `webRequest`、`declarativeNetRequest`、`tabs`、`cookies`、`history`。
- 不允许远程脚本、远程 WASM、远程配置。

### `src/background/service-worker.ts`

职责：

- 监听 install/startup/options 变更。
- 读取本地 policy。
- 调用 `syncContentScriptRegistration(policy)`。
- 不访问页面 DOM，不处理页面数据，不发网络请求。

边界：

- 只依赖 `storage.ts`、`content-registration.ts`、`policy.ts`。
- 不包含 Canvas/WebGL patch 逻辑。

### `src/background/content-registration.ts`

职责：

- 封装 `chrome.scripting.registerContentScripts`、`updateContentScripts`、`unregisterContentScripts`。
- 根据 policy 生成 `matches` 与 `excludeMatches`。
- 在权限不足时不注册，并返回明确状态给 options page。

必须处理：

- 重复注册：先 `getRegisteredContentScripts`，已存在则 update，不重复 register。
- 权限撤销：检测 optional host permission 丢失后 unregister。
- 站点排除：把 origin 转换成 match pattern，例如 `https://example.com/*`。

不处理：

- 不通过 message 接收页面脚本请求。
- 不根据页面 fingerprint 结果动态改变策略。

### `src/content/main-world.ts`

职责：

- 在 MAIN world、`document_start` 安装保护。
- 调用 `installCanvasProtection()` 与 `installWebGLProtection()`。
- 保证幂等：如果同一页面被重复注入，不重复 wrapper。

边界：

- 不使用 `chrome.*` API。
- 不读取 extension storage。
- 不创建 DOM 节点传配置。
- 不监听 `window.postMessage` 或任意页面可伪造消息。
- 不修改 `Function.prototype.toString`。

建议全局 guard：

- 使用模块闭包中的 `Symbol.for("pfg.installed")` 或不可枚举属性做幂等标记。
- 标记值只能表示“已安装”，不能包含配置、seed、版本以外的敏感状态。

### `src/protection/policy.ts`

职责：

- 定义保护模式：
  - `mode: "compatibility" | "strict"`
  - `canvas: true`
  - `webgl: true`
- MVP 默认 `compatibility`。

注意：

- 由于 MAIN world 不读 storage，MVP 的 mode 如果需要影响 MAIN world，必须通过不同注册脚本或构建常量解决。
- 为快速交付，建议第一版只注册一个 compatibility 脚本；strict 模式可作为后续小版本，除非实现成本低于 0.5 天。

### `src/protection/guards.ts`

职责：

- 提供判断是否属于“指纹型读回”的纯函数。
- 输入仅来自 canvas/context 局部属性，不访问网络、不访问 storage。

建议规则：

- `canvas` 未连接到 DOM，保护。
- CSS 尺寸为 `0x0` 或不可见，保护。
- 面积小于等于 MVP 阈值，保护。
- strict 模式下所有 Canvas/WebGL readback 都保护。

注意：规则用于隐私阻断，不用于绕过检测。不要加入针对具体风控厂商、具体脚本名、具体站点的逻辑。

### `src/protection/canvas.ts`

职责：

- 包装以下 API：
  - `HTMLCanvasElement.prototype.toDataURL`
  - `HTMLCanvasElement.prototype.toBlob`
  - `CanvasRenderingContext2D.prototype.getImageData`
  - `OffscreenCanvas.prototype.convertToBlob`，如当前浏览器支持
- 对指纹型读回返回低熵结果。

MVP 行为：

- 非指纹型、用户可见的大 Canvas：透传原生结果，降低破坏面。
- 指纹型 Canvas：
  - `getImageData` 返回同尺寸、像素清零的 `ImageData`。
  - `toDataURL` 返回同尺寸透明 Canvas 的序列化结果。
  - `toBlob` 返回同尺寸透明 Canvas 的 blob。
- 不做每次调用随机噪声。
- 不做 per-origin seed。

测试要求：

- wrapper 保留原方法异常语义的基本形状，例如非法参数仍由原生路径或等价检查处理。
- `toBlob` callback 必须异步行为合理，不阻塞页面主线程。

### `src/protection/webgl.ts`

职责：

- 包装 `HTMLCanvasElement.prototype.getContext` 与 `OffscreenCanvas.prototype.getContext`。
- 对 `webgl`、`experimental-webgl`、`webgl2` 返回 wrapper context。
- 屏蔽高熵 WebGL debug renderer 信息。
- 对少量能力参数做粗粒度归一化。
- 对指纹型 `readPixels` 读回执行阻断。

MVP 行为：

- `getExtension("WEBGL_debug_renderer_info")` 返回 `null`。
- 如果页面已获得 debug renderer 常量，再调用 `getParameter` 读取 vendor/renderer，返回 `null` 或 MVP baseline 中的通用低熵值。
- `getParameter` 对 `src/protection/webgl-baseline.ts` 中列出的少量高熵能力值做上限归一化。
- 指纹型 WebGL canvas 上的 `readPixels` 将目标 typed array 清零并返回；非指纹型可见 WebGL canvas 透传。

明确禁止：

- 不维护真实 GPU/驱动 profile 池。
- 不根据站点、脚本、请求来源自适应切换值。
- 不修补 inspector-facing 细节来追求不可检测。

### `src/protection/webgl-baseline.ts`

职责：

- 集中定义 MVP 的低熵 WebGL baseline。
- 每个 baseline 值必须附一行注释说明“兼容性目的”，不能声称模拟某个真实设备。

验收：

- baseline 文件不超过 80 行。
- 不出现具体 GPU 型号、驱动版本、设备市场名。

### `src/options/options.ts`

职责：

- 展示当前状态：未授权、已授权但关闭、已启用、权限被撤销。
- 提供操作：
  - 请求 `http://*/*`、`https://*/*` optional host permission。
  - 启用/关闭保护。
  - 添加/删除站点排除 origin。
  - 重置本地设置。
- 保存 policy 到 `chrome.storage.local`。
- 通知 service worker 同步动态内容脚本注册。

边界：

- 不展示“绕过检测”“更像真实设备”“过风控”等文案。
- 不收集遥测。
- 不提供云同步。

### `src/shared/storage.ts`

职责：

- 封装 `chrome.storage.local` 读写。
- 存储 schema 版本。
- 提供 migration。

MVP storage shape：

```ts
type StoredPolicy = {
  schemaVersion: 1;
  enabled: boolean;
  excludedOrigins: string[];
  mode: "compatibility";
};
```

### `tests/fixtures/fingerprint-page.html`

职责：

- 提供页面主世界脚本调用 Canvas/WebGL 的可重复测试页。
- 输出结果到 DOM，供 Playwright 断言。

要求：

- fixture 只能用于验证保护是否生效，不包含第三方 fingerprint 库。
- 不加入针对真实反欺诈平台的样例。

## Acceptance criteria, pass/fail

1. Fresh install 后，`chrome.scripting.getRegisteredContentScripts()` 中不存在 `privacy-protection-main-world`。Pass/Fail。
2. 用户未授权 optional host permission 时，扩展不会向任何 http/https 页面注入保护脚本。Pass/Fail。
3. 用户授权并启用后，background 注册 `world: "MAIN"`、`runAt: "document_start"`、`allFrames: true` 的动态内容脚本。Pass/Fail。
4. `manifest.json` 不包含 `web_accessible_resources`、默认 `host_permissions`、`tabs`、`webRequest`、`declarativeNetRequest`、`externally_connectable`。Pass/Fail。
5. 仓库中搜索不到 `postMessage("*")`、`dataset.seed`、`data-seed`、远程脚本 URL、CDN runtime import。Pass/Fail。
6. 测试页页面脚本调用 Canvas 指纹型 `getImageData` 时，返回低熵归一化结果。Pass/Fail。
7. 测试页页面脚本调用 Canvas 指纹型 `toDataURL` 时，返回透明同尺寸结果，而不是原始高熵绘制结果。Pass/Fail。
8. 测试页页面脚本调用 `getExtension("WEBGL_debug_renderer_info")` 时返回 `null`。Pass/Fail。
9. 测试页页面脚本调用受保护 WebGL `readPixels` 时，目标 buffer 被低熵化。Pass/Fail。
10. 关闭保护并刷新页面后，测试页读数恢复原生未保护结果。Pass/Fail。
11. 排除某 origin 并刷新后，该 origin 不再被保护，其它未排除 origin 仍被保护。Pass/Fail。
12. 扩展运行期间 DevTools Network 中没有扩展发起的外部请求。Pass/Fail。
13. `npm test`、`npm run test:e2e`、`npm run build` 全部通过。Pass/Fail。
14. README 或 options 文案明确声明：该扩展用于隐私研究与防指纹，不保证不可检测，不用于绕过风控。Pass/Fail。

## Testing plan by layer

| Layer | What | Count |
|-------|------|-------|
| Static manifest tests | 校验权限、WAR、远程 URL、CSP、optional host permissions | +6 |
| Static source scan | 禁止 `postMessage("*")`、dataset seed、外部 runtime import、真实 GPU profile 名称 | +5 |
| Unit | `origins.ts` origin 解析、exclude match pattern 生成、registration diff | +8 |
| Unit | Canvas guard、Canvas wrapper 低熵输出、异常路径 | +8 |
| Unit | WebGL wrapper、debug extension 屏蔽、baseline 参数 | +8 |
| Integration | service worker 启用/关闭/权限撤销/重复注册 | +5 |
| E2E | Playwright 加载 unpacked extension，fixture 页面验证 MAIN world Canvas/WebGL 生效 | +6 |
| Manual QA | 20 个常见站点浏览、登录、视频、地图、文档编辑、WebGL demo | 20 cases |
| Security review | 打包产物人工检查、Network 观察、Chrome extension warning 记录 | +1 checklist |

### Required E2E fixtures

- `fingerprint-page.html`
  - 页面脚本直接调用 2D Canvas `getImageData`、`toDataURL`、`toBlob`。
  - 断言保护开启前后输出不同。
- `webgl-page.html`
  - 页面脚本直接调用 WebGL debug extension、`getParameter`、`readPixels`。
  - 断言 debug renderer 不暴露原始值。
- `excluded-origin-page.html`
  - 验证排除列表生效。

## Rollout plan

1. Local unpacked build
   - 完成构建、单测、fixture E2E。
   - 手动在 `chrome://extensions` 加载 unpacked extension。
2. Internal alpha
   - 仅给内部研究/开发用户。
   - 默认关闭，用户明确授权后启用。
   - 收集破坏性案例，但不收集遥测；问题由用户手动提交。
3. Privacy/security review
   - 检查 manifest 权限、打包产物、依赖、options 文案、无外联。
   - 审查是否出现反检测、风控规避或真实设备伪装文案。
4. Public beta zip 或 GitHub release
   - 发布源码与构建说明。
   - Release notes 写清楚仅保护 Canvas/WebGL，且是保守阻断/归一化。
5. Chrome Web Store submission
   - 使用同一构建产物。
   - 商店描述必须透明解释权限原因与不收集数据。

## Rollback plan

- 用户级 rollback：
  - Options page 关闭保护，background 注销动态内容脚本。
  - 用户刷新受影响页面。
  - 如仍有问题，Chrome 扩展页禁用或移除扩展。
- 发布级 rollback：
  - 撤回 GitHub release 或标记为 deprecated。
  - Chrome Web Store 下架当前版本或发布 `0.1.x` hotfix，把 `enabled` 默认设为 false 并 unregister 脚本。
- 代码级 rollback：
  - Revert MVP PR。
  - 因无后端、无云同步、无数据迁移，rollback 不需要数据恢复。
- 权限 rollback：
  - 用户可在 Chrome extension site access 设置中撤销 host permission。
  - Options page 需显示权限已撤销状态，并停止注册脚本。

## Security/privacy review gates

### Gate 1: Purpose and abuse boundary

- README、options page、store listing 必须说明隐私研究/防指纹用途。
- 禁止出现“绕过风控”“过检测”“批量账号”“anti-sybil bypass”“stealth”等营销或功能表述。
- 不接受针对特定平台风控的配置或测试 fixture。

### Gate 2: Permission review

- `permissions` 只能是 `storage`、`scripting`。
- host 权限只能出现在 `optional_host_permissions`。
- 新增任何权限必须单独安全审查。

### Gate 3: Data and network review

- 无 fetch/XHR/WebSocket/beacon 到外部网络。
- 无 telemetry。
- 无 remote config。
- 无用户浏览历史、页面内容、fingerprint 结果持久化。

### Gate 4: Page boundary review

- 无 `web_accessible_resources`，除非后续版本有单独 spec 和审查。
- 无 `postMessage("*")`。
- 无 seed、policy、内部状态写入 dataset、DOM attribute、URL、localStorage、sessionStorage。
- MAIN world 脚本不接受页面消息改变保护行为。

### Gate 5: Supply chain review

- 锁定依赖版本。
- 构建产物可复现。
- 禁止 runtime CDN。
- `npm audit` 或等价工具无 high/critical 未解释项。

### Gate 6: Compatibility and honesty

- 不把可检测性当 bug，除非它导致功能破坏或隐私泄漏。
- 不实现 `Function.prototype.toString` stealth patch。
- 不伪造真实 GPU/设备 profile。

## Effort estimate by component

| Component | Estimate | Notes |
|-----------|----------|-------|
| Project scaffold/build | 0.5 day | Vite + TS + MV3 output layout |
| Manifest and permissions | 0.5 day | optional host permission + no WAR |
| Background registration | 1 day | register/update/unregister, permission revoked states |
| Options page minimal UI | 1 day | enable/disable, permission request, exclusions, reset |
| Canvas protection | 1.5 days | wrappers, guards, unit tests |
| WebGL protection | 2 days | context wrapper, debug extension block, readPixels, unit tests |
| E2E fixtures and Playwright | 1.5 days | extension load, page-world assertions |
| Manual QA and review gates | 1 day | 20-site smoke + security checklist |
| Docs/release notes | 0.5 day | README, privacy statement, known limits |

Total: 9 engineer-days for a careful MVP.  
Fast path: 5-6 engineer-days if strict mode is deferred and manual QA is limited to alpha.

## Open questions

1. 默认授权模型：是否接受“新安装默认不保护，用户进入 options page 授权后才保护”？候选 A 建议接受，因为它换来最小权限与透明 consent。
2. `allFrames: true` 是否纳入 MVP？候选 A 建议纳入，因为第三方 iframe 也是常见 fingerprint 面；但 `matchAboutBlank` 与 `matchOriginAsFallback` 保持 false，避免扩大到难解释 frame。
3. Canvas compatibility 阈值具体取值是否要在 MVP 前用 20 个站点 smoke test 调整？建议先用固定小阈值，避免大画布应用被破坏。
4. Strict mode 是否放入 0.1.0？候选 A 建议不放，除非实现不超过 0.5 day；先保证 compatibility 模式可用。
5. 是否需要 popup？候选 A 建议不做 popup，options page 足够；popup 可作为后续易用性增强。
6. Chrome 最低版本是否锁定为 111？实现开始前需用当前 Chrome Stable 验证动态注册 MAIN world 字段；若需要更高版本，更新 `minimum_chrome_version`。
7. 是否公开 threat model 文档？候选 A 建议 MVP PR 内至少包含 README 的简版 threat model，完整 threat model 后续补。
