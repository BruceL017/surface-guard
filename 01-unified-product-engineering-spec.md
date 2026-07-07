# Surface Guard 统一开发 Spec

状态: Draft  
日期: 2026-07-06  
来源: 候选 A MVP 方案 + 候选 B 安全优先方案 + 候选 C 研究测试台方案  
定位: 透明的隐私研究 / 防指纹浏览器扩展  
非定位: anti-sybil 绕过、风控规避、反作弊规避、批量账号或反检测工具

## 0. Executive Decision

最终采用路线:

- 主开发路径采用候选 A: Chrome MV3 MVP, 默认不注入, 用户授权后动态注册 MAIN world content script, 第一版只做 Canvas + WebGL。
- 安全边界采用候选 B: 默认 Off, 无 `web_accessible_resources`, 无 `postMessage("*")`, seed/salt/policy 不进入 DOM, 本地日志不保存原始指纹值。
- 验证体系采用候选 C: 先建本地 fingerprint lab, 用 Playwright 验证 main world / isolated world 对照、baseline 差异、稳定性和安全 gate。

一句话: 先做一个能证明真实页面主世界生效、权限最小、无外联、边界清楚的 Canvas/WebGL 隐私防护 MVP。

## 1. Problem & Why Now

浏览器指纹脚本可以通过 Canvas、WebGL、Audio、Navigator 等接口组合出高熵标识。用户想从头打造一个类似 `juu17/browser-fingerprint-shuffler` 的工具，但此前审查显示原仓库虽然没有发现后门、外联或恶意 payload，却存在明显工程和隐私边界问题:

- 全站默认注入扩大误伤面和可检测面。
- WebGL page-world patch 暴露明显特征。
- `web_accessible_resources` 对 `<all_urls>` 开放。
- `postMessage("*")` 形成页面可触发的 WebGL oracle。
- seed 通过 DOM dataset 暴露。
- Canvas / Audio / Navigator 可能只改 content script 隔离世界，真实页面主世界不生效。

现在从头做，比修补原仓库更合理。核心不是追求不可检测，而是做出一个透明、可验证、最小权限、边界清楚的隐私研究扩展。

## 2. Success Metrics

1. 权限最小化: `manifest.json` 只包含 `storage`、`scripting` 和 `optional_host_permissions` 中的 `http://*/*` / `https://*/*`; 不声明默认 `<all_urls>` host permission。
2. 默认安全: fresh install 后不注入任何普通网页; 用户显式启用站点或全局保护后才注册内容脚本。
3. 主世界生效: Playwright 测试页中的普通页面脚本直接调用 Canvas/WebGL API 时，能观察到预期保护行为。
4. 无已知边界问题: 静态扫描不允许 `postMessage("*")`、DOM seed 暴露、宽泛 `web_accessible_resources`、远程脚本、遥测外联。
5. 可回滚: 用户关闭站点保护并刷新后，该站点恢复浏览器原生行为。
6. 可解释: README/options 文案明确说明用途、限制和非用途，不承诺不可检测，不提供风控绕过话术。

## 3. Scope

### In

- Chrome MV3 扩展。
- TypeScript + Vite + Vitest + Playwright。
- 默认 Off, 用户显式启用后动态注册 MAIN world content script。
- MVP 只支持 Canvas 和 WebGL。
- Minimal options page:
  - 请求 / 撤销 host permission。
  - 启用 / 关闭保护。
  - 站点排除列表。
  - 清除本地设置。
- 本地 fingerprint lab:
  - baseline run。
  - with-extension run。
  - main world / isolated world 对照。
  - JSON + Markdown 差异报告。
- 安全 gate:
  - Manifest 权限检查。
  - 源码禁止项扫描。
  - seed/salt 不进入页面边界。
  - 无网络外联。

### Out

- 后端、账号系统、云同步、远程配置、遥测。
- Firefox/Safari/Edge 专项兼容。
- Audio、Navigator、WebRTC、字体、媒体设备、Battery、Performance、Timezone、Locale。
- 真实设备 profile 池、GPU profile 池、批量身份生成。
- 针对具体平台、风控厂商、登录系统、反作弊系统的适配。
- 隐藏扩展痕迹、伪造原生源码字符串、修补 `Function.prototype.toString`。
- 复制原审查仓库代码。

## 4. Verified Lessons From Audited Repo

验证日期: 2026-07-06

| 观察项 | 审查结论 | 新项目约束 |
|---|---|---|
| 恶意行为 | 未发现后门、外联、恶意 payload | 不把它当恶意样本, 但不继承其架构弱点 |
| 扩展模型 | Chrome MV3 扩展 | 继续采用 MV3 |
| 注入范围 | 全站注入 | 新项目默认 Off, 用户授权后注入 |
| 世界隔离 | 部分 hook 可能只在 isolated world 生效 | 必须用 main world 测试验证 |
| WebGL | page-world patch 可检测 | 不追求 stealth, 只做透明低熵保护 |
| WAR | 全站暴露 helper 脚本 | v1 不声明 `web_accessible_resources` |
| Messaging | `postMessage("*")` oracle | v1 不做 page-to-extension message bridge |
| Seed | seed 进入 dataset | seed/salt/policy 不进入 DOM、window、message、console |

## 5. Threat Model And Non-Goals

### Assets To Protect

- 用户启用保护的站点列表。
- 本地 salt 和 per-site 派生材料。
- 本地策略配置。
- 本地审计/调试摘要。
- 页面内容、表单内容、cookie、localStorage 不应被读取或记录。

### Adversaries

- 普通网站脚本: 可读取 DOM、调用浏览器 API、做一致性检查。
- 指纹脚本: 可重复调用 Canvas/WebGL 并比较稳定性。
- 恶意页面: 可尝试监听 message、扫描 DOM、观察 console、枚举资源。

### Non-Goals

- 不保证抵御高级风控建模系统。
- 不绕过访问控制、封禁、支付风控、反作弊、限购。
- 不提供平台定制化逃避策略。
- 不收集用户指纹数据集。

## 6. User Stories

### Story 1: 默认安装不影响网页

Given 用户首次安装扩展  
When 用户访问任意普通网站  
Then 扩展不注入页面脚本、不修改 DOM、不发网络请求  
And options 页面显示保护为 Off

### Story 2: 用户显式启用保护

Given 用户打开 options page  
When 用户请求 host permission 并启用保护  
Then service worker 注册 MAIN world content script  
And 后续页面加载时 Canvas/WebGL 保护生效

### Story 3: 用户关闭站点保护

Given 某个站点启用保护后出现兼容问题  
When 用户把该站点加入排除列表并刷新  
Then 该站点恢复浏览器原生行为  
And 其它未排除站点仍按策略保护

### Story 4: 开发者验证保护真实生效

Given fingerprint lab 已启动  
When 开发者运行 baseline 与 with-extension 测试  
Then 报告区分 main world 和 isolated world  
And isolated-only 改动判定为失败

### Story 5: 安全 reviewer 验证边界

Given 代码进入 PR 或 release candidate  
When 运行 `test:security`  
Then 若出现 `postMessage("*")`、DOM seed 暴露、宽泛 WAR、远程脚本或默认全站注入，测试失败

## 7. Architecture

### High-Level Runtime

```text
options page
  -> chrome.permissions.request(optional host permissions)
  -> chrome.storage.local policy
  -> service worker syncs dynamic content script registration

service worker
  -> reads policy
  -> registers / unregisters MAIN world content script
  -> no page DOM access
  -> no network requests

MAIN world content script
  -> installs Canvas/WebGL wrappers
  -> no chrome.* API
  -> no storage access
  -> no DOM secret writes
  -> no message bridge

fingerprint lab
  -> baseline run
  -> with-extension run
  -> main/isolated comparison
  -> reports + pass/fail gates
```

### Proposed Repository Layout

```text
surface-guard/
  manifest.json
  package.json
  vite.config.ts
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
      webgl-baseline.ts
    policy/
      policy-types.ts
      policy-engine.ts
      origin.ts
    shared/
      storage.ts
      constants.ts
    options/
      index.html
      options.ts
      options.css
  lab/
    server/
      index.ts
    pages/
      fingerprint-page.html
      webgl-page.html
    probes/
      canvas.ts
      webgl.ts
      types.ts
    runner/
      run-baseline.ts
      run-with-extension.ts
      collect.ts
    report/
      diff.ts
      stability.ts
      render-markdown.ts
    security/
      static-rules.ts
  tests/
    unit/
    e2e/
  docs/
    privacy-boundaries.md
    measurement.md
    acceptable-use.md
```

## 8. Implementation Details

### `manifest.json`

Required:

- `manifest_version: 3`
- `permissions: ["storage", "scripting"]`
- `optional_host_permissions: ["http://*/*", "https://*/*"]`
- background service worker as module
- options page

Forbidden in v1:

- default `host_permissions`
- `web_accessible_resources`
- `externally_connectable`
- `tabs`, `cookies`, `webRequest`, `declarativeNetRequest`, `debugger`, `downloads`
- remote script URLs

### `src/background/content-registration.ts`

Responsibilities:

- Register dynamic content script only when policy says enabled and permission exists.
- Use:
  - `world: "MAIN"`
  - `runAt: "document_start"`
  - `allFrames: true`
  - `matchAboutBlank: false`
  - `matchOriginAsFallback: false`
- Update `excludeMatches` from user exclusions.
- Unregister when disabled or permission revoked.

Must handle:

- Duplicate registration.
- Permission revoked while enabled.
- Invalid origin entries.

### `src/content/main-world.ts`

Responsibilities:

- Install Canvas and WebGL protections.
- Be idempotent.
- Avoid extension APIs and secrets.

Forbidden:

- `chrome.*`
- `window.postMessage`
- DOM writes for configuration.
- `console.log` fixed banner.
- `Function.prototype.toString` patch.

### `src/protection/canvas.ts`

MVP APIs:

- `HTMLCanvasElement.prototype.toDataURL`
- `HTMLCanvasElement.prototype.toBlob`
- `CanvasRenderingContext2D.prototype.getImageData`
- `OffscreenCanvas.prototype.convertToBlob` when available

MVP behavior:

- Visible, large, user-facing canvas: pass through.
- Fingerprint-like small or hidden canvas: return low-entropy transparent output.
- No random noise.
- No per-origin seed in v1 Canvas path.

### `src/protection/webgl.ts`

MVP APIs:

- Wrap `HTMLCanvasElement.prototype.getContext`.
- Cover `webgl`, `experimental-webgl`, `webgl2`.

MVP behavior:

- `getExtension("WEBGL_debug_renderer_info")` returns `null`.
- Protected `readPixels` on fingerprint-like canvas returns low-entropy buffer.
- A small `webgl-baseline.ts` may normalize high-entropy capability values.

Forbidden:

- GPU/driver profile pools.
- Real device model simulation.
- Site-specific switching.
- Vendor strings containing project-specific markers.

### `src/policy/*`

Policy shape:

```ts
type ProtectionMode = "off" | "compatibility";

interface StoredPolicy {
  schemaVersion: 1;
  enabled: boolean;
  excludedOrigins: string[];
  mode: ProtectionMode;
}
```

Rules:

- Unknown or invalid policy returns Off.
- Invalid URL returns Off.
- Storage failure returns Off.
- eTLD+1 grouping is out of v1; use origin for isolation.

### `lab/*`

The lab is a required part of v1, not a later nice-to-have.

Required commands:

```bash
pnpm lab:baseline
pnpm lab:with-extension
pnpm lab:report
pnpm test:security
pnpm test
pnpm test:e2e
```

Report fields:

- browser version
- extension build id or local commit
- origin
- surface
- probe
- world: `main` or `isolated`
- baseline hash
- with-extension hash
- expectedChanged
- actualChanged
- stabilityRate
- notes

Report must not contain:

- seed
- salt
- full raw high-entropy fingerprint values
- page text
- cookies
- localStorage

## 9. Acceptance Criteria

1. Fresh install 后，未授权站点不会注册或执行任何普通网页 content script。Pass/Fail。
2. 用户授权并启用后，动态内容脚本以 `world: "MAIN"` 和 `runAt: "document_start"` 注册。Pass/Fail。
3. `manifest.json` 不包含默认 host permissions、`web_accessible_resources` 或高危权限。Pass/Fail。
4. 源码静态扫描找不到 `postMessage("*")`、seed DOM 写入、远程 runtime import、固定 console banner。Pass/Fail。
5. 测试页 main world 调用 Canvas 指纹型 `getImageData` 时返回低熵结果。Pass/Fail。
6. 测试页 main world 调用 Canvas 指纹型 `toDataURL` 时返回低熵结果。Pass/Fail。
7. 测试页 main world 调用 `getExtension("WEBGL_debug_renderer_info")` 时返回 `null`。Pass/Fail。
8. 测试页 main world 调用受保护 WebGL `readPixels` 时目标 buffer 低熵化。Pass/Fail。
9. Lab 报告能区分 main world 与 isolated world; isolated-only 改动判定失败。Pass/Fail。
10. 同一 origin 同一 profile 连续 20 次声明稳定的 probe hash 一致率为 100%。Pass/Fail。
11. 关闭保护并刷新后，测试页恢复原生未保护读数。Pass/Fail。
12. 排除某 origin 后，该 origin 不再被保护，其它启用 origin 仍被保护。Pass/Fail。
13. 扩展运行期间无外部网络请求。Pass/Fail。
14. README/options/store 文案声明用途和非用途，不承诺不可检测，不描述风控绕过。Pass/Fail。

## 10. Testing Plan

| Layer | What | Target |
|---|---|---|
| Static manifest | 权限、WAR、host scope、remote URLs | +8 tests |
| Static source | 禁止 `postMessage("*")`、DOM seed、console banner、network APIs | +8 tests |
| Unit | origin parsing, policy engine, registration diff | +12 tests |
| Unit | Canvas guards and wrappers | +8 tests |
| Unit | WebGL debug extension block, readPixels behavior | +8 tests |
| Integration | service worker enable/disable/permission revoked | +6 tests |
| Lab | baseline run and with-extension run | +4 tests |
| E2E | Playwright loads extension and verifies main world behavior | +6 tests |
| Compatibility | local static page suite plus 20-site manual smoke | 95% no critical breakage |
| Security review | no external network, no broad permissions, no secrets crossing boundary | release gate |

Required failure fixtures:

- isolated-only fake hook must fail lab.
- DOM seed fake implementation must fail security gate.
- `postMessage("*")` fake implementation must fail security gate.
- default `<all_urls>` manifest snippet must fail manifest gate.

## 11. Rollout Plan

### Phase 0: Project Skeleton And Boundaries

- Create MV3 build scaffold.
- Add README, acceptable use, privacy boundaries.
- Add manifest static tests.

Done when fresh install is inert and tests prove no default injection.

### Phase 1: Fingerprint Lab

- Add lab server, probe pages, baseline runner.
- Add main / isolated world comparison.
- Add report generator.

Done when `pnpm lab:baseline` produces stable report and isolated-only fake hook fails.

### Phase 2: Permission And Registration

- Add options page.
- Add optional host permission request.
- Add dynamic MAIN world registration.
- Add enable/disable/exclusion behavior.

Done when Playwright proves registration only occurs after explicit enable.

### Phase 3: Canvas MVP

- Add Canvas wrappers and guards.
- Add unit, lab, E2E coverage.

Done when Canvas acceptance criteria pass and compatibility smoke has no critical breakage.

### Phase 4: WebGL MVP

- Add WebGL debug renderer block and protected readPixels behavior.
- Keep behavior conservative.
- Add rendering smoke tests.

Done when WebGL acceptance criteria pass without obvious rendering breakage.

### Phase 5: Alpha Release

- Run full security/privacy gate.
- Publish source and local unpacked build instructions.
- No Chrome Web Store submission until manual QA and review complete.

## 12. Rollback Plan

- User rollback: disable protection in options, refresh page.
- Site rollback: add origin to exclusions, refresh page.
- Family rollback: disable Canvas or WebGL module in policy/build flag.
- Release rollback: revert release or ship hotfix with `enabled: false` default and unregister content scripts.
- Data rollback: clear `chrome.storage.local` settings; no server data exists.
- Code rollback: revert feature PR; lab remains as verification infrastructure.

## 13. Security And Privacy Review Gates

### Gate 1: Purpose Boundary

- Docs must say privacy research / defensive fingerprint reduction.
- Docs must not contain风控绕过、批量账号、反作弊规避、stealth 营销。

### Gate 2: Permissions

- Only `storage` and `scripting` in `permissions`.
- Host access only through `optional_host_permissions`.
- Any new permission requires separate review.

### Gate 3: Page Boundary

- No `web_accessible_resources` in v1.
- No `postMessage("*")`.
- No seed/salt/policy in DOM, dataset, URL, page storage, window globals, message events, console.
- MAIN world script cannot receive page commands that change policy.

### Gate 4: Data Boundary

- No external network.
- No telemetry.
- No remote config.
- No raw fingerprint values in logs or reports.

### Gate 5: Supply Chain

- Lock dependencies.
- No runtime CDN.
- Build output reproducible enough for source review.
- No high/critical dependency issue without documented mitigation.

## 14. Effort Estimate

| Component | Estimate |
|---|---:|
| Project scaffold and build | 0.5 day |
| Manifest and static gates | 0.5 day |
| Fingerprint lab baseline | 2 days |
| Main / isolated comparison | 1 day |
| Background registration and permissions | 1 day |
| Minimal options page | 1 day |
| Canvas protection | 1.5 days |
| WebGL protection | 2 days |
| E2E and report generation | 1.5 days |
| Security gates and failure fixtures | 1 day |
| Manual QA and docs | 1 day |

Total: about 13 engineer-days for a careful MVP.

## 15. Open Questions

1. v1 是否只支持 Chrome Stable, 还是也固定 Chromium bundled 版本用于 CI?
2. Lab 多 origin 用不同 localhost 端口, 还是要求 hosts 文件映射 `lab-a.test` / `lab-b.test`?
3. 是否把 options page 作为唯一 UI, 暂缓 popup?
4. WebGL v1 是否只做 debug renderer block, 把 `readPixels` 低熵化放到 strict/lab-only?
5. 是否需要 `docs/acceptable-use.md` 单独成文并作为发布前 gate?
6. Chrome Web Store 是否是目标, 还是先只做 GitHub release / unpacked extension?

## 16. Version Selection Notes

- 候选 A 是主线: 最适合马上开工, 范围最清楚。
- 候选 B 是安全约束来源: 防止重复原仓库的边界错误。
- 候选 C 是验证体系来源: 防止只在 isolated world 自测成功。

本统一版刻意不追求覆盖所有 surface。先把 Canvas/WebGL、权限、边界和验证做对，再决定是否扩展到 Audio/Navigator。
