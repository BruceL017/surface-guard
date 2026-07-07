# 候选开发文档 B: 安全优先的浏览器指纹研究扩展

状态: 候选草案 B  
取向: 安全优先、隐私优先、默认最少注入  
目标用户: 隐私研究者、浏览器隐私工程师、希望理解和降低被动指纹采集的高级用户  
非目标用户: 试图绕过平台风控、反滥用、反作弊、反 Sybil 系统的人

## Problem & Why now

浏览器指纹采集越来越依赖 Canvas、WebGL、Audio、Navigator 等 API 的组合信号。用户很难知道哪些站点正在读取这些信号，也很难在不破坏网站功能的前提下做透明、可审计的隐私保护实验。

现有参考仓库 `juu17/browser-fingerprint-shuffler` 证明了一个小型 MV3 扩展可以扰动这些信号，但审计结论显示它的设计默认面太大: 全站注入、页面世界 WebGL patch 可检测、`web_accessible_resources` 对 `all_urls` 开放、`postMessage("*")` helper 暴露 oracle、seed 进入 DOM、部分 Canvas/Audio/Navigator 逻辑可能只作用在 content script 隔离世界，真实页面不生效。

现在应该从头做一个安全优先版本，而不是直接修补原仓库。原因是核心选择不同: 默认站点级显式启用、策略引擎先行、无 DOM seed、无 helper 跨世界通信、无固定 console 日志、审计日志仅本地保存。交付可以慢一点，但可检测面、误伤面和隐私泄露面必须从架构上收窄。

## Success metrics

1. 默认安装后，未启用站点上不注入页面世界脚本，`chrome.scripting` 注入次数为 0，且不修改网页可见 DOM。
2. 在启用站点上，Canvas/WebGL/Audio/Navigator 策略按站点配置生效，测试页可观察到稳定的同源会话行为，但不会暴露 seed、salt 或内部策略对象到 DOM、dataset、全局变量、message channel。
3. 扩展清单不声明 `web_accessible_resources`，不使用 `postMessage("*")`，不发起任何远程网络请求。
4. 对 20 个常见站点的 smoke test 中，默认配置不破坏登录、播放、表单、地图或 WebGL 基础渲染；出现破坏时可一键关闭该站点策略并立即恢复。
5. 安全审查完成后，高危项为 0，中危项必须有明确修复或 documented defer，且所有 review gates 有可重复验证命令或手工步骤。

## Scope

### In / 范围内

- Chrome MV3 扩展，优先支持 Chromium 系浏览器。
- 站点级显式启用: 默认关闭，对用户选择的 origin 或 eTLD+1 启用。
- 分级策略:
  - `observe`: 仅本地记录该站点访问了哪些指纹相关 API，不扰动。
  - `balanced`: 对低破坏 API 做保守扰动，并提供快速关闭。
  - `strict`: 对更多 API 启用扰动，用于研究环境，默认不推荐给普通站点。
- 本地策略引擎: 基于站点、API 类别、模式、用户选择决定是否注入与如何扰动。
- 本地审计日志: 只保存事件摘要、站点、策略版本、API 类别、时间戳，不保存页面内容、seed、原始指纹值。
- Popup/options 管理界面: 查看当前站点状态、切换策略、查看本地日志、清除数据。
- 自动化测试覆盖扩展清单、策略引擎、注入边界、无外联、无 seed 泄露、基本兼容性。

### Out / 范围外

- 不做绕过 anti-sybil、反作弊、风控、登录异常检测或账号关联系统的功能。
- 不提供针对具体平台的反检测配置、指纹伪装配方或成功率指标。
- 不把审计日志上传云端，不做遥测，不接第三方分析 SDK。
- 不支持 Firefox/Safari 作为首版目标。
- 不做“全站默认开启”的模式。
- 不承诺不可检测。目标是减少可检测面和误伤，而不是制造不可检测工具。

## Verified current state / lessons from audited repo

已审计参考仓库结论:

- 类型: Chrome MV3 扩展。
- 核心机制: storage salt + per-origin seed，对 Canvas、WebGL、Audio、Navigator 进行扰动。
- 安全结论: 未发现后门、外联或恶意 payload。
- 主要弱点:
  - 默认全站注入，扩大了兼容性风险和可检测面。
  - 页面世界 WebGL patch 明显，容易被站点用一致性检查识别。
  - `web_accessible_resources` 对 `all_urls` 开放，暴露扩展资源枚举面。
  - `postMessage("*")` WebGL helper 形成跨世界 oracle。
  - seed 通过 `dataset` 暴露到 DOM，页面脚本可读取。
  - Canvas/Audio/Navigator 的部分 patch 可能停留在 content-script 隔离世界，对真实页面脚本不生效。
  - 固定 console 日志增加扩展存在性信号。

本 spec 的设计选择:

- 以站点显式启用替代全站注入。
- 以策略引擎决定是否注入，拒绝在每个页面无条件加载 patch。
- 不声明 `web_accessible_resources`，不通过页面可访问 helper 脚本传递能力。
- 不使用 `window.postMessage` 作为扩展内部通道。
- seed、salt、策略内部状态只存在 extension context 或 closure，不进入 DOM、dataset、storage 明文导出或网页全局对象。
- 观测和调试只写本地扩展日志，不写固定 console banner。

## Threat model and non-goals

### Assets to protect

- 用户浏览历史和站点启用列表。
- 扩展 salt、per-site seed、策略配置。
- 本地审计日志。
- 用户对某站点是否启用保护的状态。
- 扩展存在性和注入行为，尽量减少被普通页面脚本轻易枚举。

### Adversaries

- 普通网站脚本: 可读取页面 DOM、调用浏览器 API、运行一致性检查。
- 指纹采集脚本: 可批量调用 Canvas/WebGL/Audio/Navigator API 并比较结果稳定性。
- 恶意页面: 可尝试监听 message、扫描 DOM 属性、触发异常路径、诱导资源加载。
- 本机其它扩展或恶意软件: 不作为首版强防御对象，只降低明文暴露。

### Trust boundaries

- Service worker、extension pages、`chrome.storage.local` 是扩展信任边界内。
- Web page DOM、page world JS、network、console 是不可信边界。
- Content script 隔离世界是中间层: 可调用扩展 API，但任何写入 DOM 或页面事件都视为可能泄露。

### Non-goals

- 不保证抵御具备完整浏览器行为建模能力的高级检测系统。
- 不提供平台定制化逃避策略。
- 不模拟真实硬件或真实用户画像。
- 不绕过访问控制、封禁、支付风控、广告反作弊、票务限购或游戏反作弊。
- 不收集或共享用户指纹数据集。

## User stories, Given/When/Then

### Story 1: 默认安全安装

Given 用户首次安装扩展  
When 用户访问任意网站  
Then 扩展不注入页面世界脚本，不修改网页可见 DOM，不产生远程请求  
And popup 显示当前站点为 `Off`

### Story 2: 对单个站点启用 observe

Given 用户打开 `https://example.test`  
When 用户在 popup 中选择 `Observe`  
Then 该 origin 的访问事件只记录到本地审计日志  
And Canvas/WebGL/Audio/Navigator 返回值不被扰动  
And 日志中不包含原始指纹值或页面内容

### Story 3: 对单个站点启用 balanced

Given 用户已对 `https://example.test` 启用 `Balanced`  
When 页面调用已支持的指纹相关 API  
Then 策略引擎只启用该模式允许的补丁  
And 同一 origin 在同一策略版本下行为稳定  
And seed 不出现在 DOM、dataset、window 全局属性、message event 或 console 日志

### Story 4: 站点破坏后快速恢复

Given 某站点启用 `Balanced` 后出现功能异常  
When 用户在 popup 中切换为 `Off` 并刷新页面  
Then 该站点不再注入相关脚本  
And 页面恢复浏览器原生行为  
And 本地日志记录一次策略关闭事件

### Story 5: 用户清除本地隐私状态

Given 用户打开 options 页面  
When 用户点击清除站点策略和审计日志  
Then `chrome.storage.local` 中的站点配置、日志、salt、seed 派生缓存全部删除  
And 下次启用站点时重新生成本地 salt

### Story 6: 安全审查者验证无外联

Given 审查者运行自动化测试  
When 测试监控 `fetch`、`XMLHttpRequest`、`navigator.sendBeacon`、WebSocket 和 extension permissions  
Then 扩展没有远程请求路径  
And manifest 不包含不必要 host permissions 或 `web_accessible_resources`

## Security-first architecture

### 架构概览

```text
extension service worker
  |-- policy engine
  |-- local storage adapter
  |-- seed derivation module
  |-- local audit log module
  |
popup/options UI
  |-- reads current tab origin
  |-- writes explicit site policy
  |-- displays local audit summaries
  |
content script gate
  |-- runs only when policy says observe/balanced/strict
  |-- performs no DOM seed writes
  |-- does not expose extension resources
  |
page-world patch bundle, optional
  |-- injected only for APIs that require page-world behavior
  |-- receives only minimal derived parameters through non-DOM injection arguments when supported
  |-- avoids message channels and fixed logs
```

### 核心规则

- Default deny: no site policy means no injection.
- Least host access: request site access only when the user enables a site.
- No `web_accessible_resources`: no page-loadable helper scripts in v1.
- No `postMessage` helper: extension internals never communicate through page-visible wildcard channels.
- No DOM secrets: seed, salt, policy internals, debug identifiers never enter DOM attributes, dataset, text nodes or page globals.
- No fixed console logs: developer diagnostics behind explicit extension-page debug view only.
- Local-only logs: all audit data stays in `chrome.storage.local` or IndexedDB owned by the extension.
- Policy versioning: every behavior-changing policy has a version so logs and rollback are interpretable.
- Fail closed: if policy load, seed derivation or injection eligibility fails, do not inject.

### 按 API 家族的策略

- Canvas: prefer minimal, deterministic per-origin perturbation only in enabled modes. Tests must prove real page script sees intended behavior where supported.
- WebGL: highest risk for detectability. v1 may ship WebGL as `observe` only unless security review approves page-world patch. Any WebGL perturbation must pass consistency tests and must not use helper resources or message oracles.
- Audio: enable only after automated worklet/offline context tests show low breakage. Do not log raw buffer data.
- Navigator: only modify narrow, explicitly listed properties where behavior is stable and reversible. Do not invent broad fake profiles.

## Implementation details with concrete files and module boundaries

Suggested repo layout:

```text
extension/
  manifest.json
  src/
    background/
      service-worker.ts
      message-router.ts
    policy/
      policy-engine.ts
      policy-types.ts
      site-key.ts
    privacy/
      seed-store.ts
      seed-derive.ts
      audit-log.ts
    injection/
      injection-controller.ts
      content-gate.ts
      page-patches/
        canvas.ts
        webgl.ts
        audio.ts
        navigator.ts
        index.ts
    ui/
      popup/
        Popup.tsx
        current-site-state.ts
      options/
        Options.tsx
        AuditLogView.tsx
    shared/
      permissions.ts
      origin.ts
      result.ts
  test/
    unit/
    extension/
    e2e/
    fixtures/
```

### `extension/manifest.json`

- Use MV3.
- Required permissions for v1:
  - `storage`
  - `activeTab`
  - `scripting`
  - optional host permissions requested per site.
- Must not include:
  - `web_accessible_resources`
  - broad default `host_permissions` such as `<all_urls>`
  - remote script permissions
  - unnecessary APIs like `tabs` unless a concrete code path requires it.

Pass condition: manifest static test fails if forbidden keys or broad permissions appear.

### `src/policy/policy-types.ts`

Defines stable policy types:

```ts
export type ProtectionMode = "off" | "observe" | "balanced" | "strict";

export type ApiFamily = "canvas" | "webgl" | "audio" | "navigator";

export interface SitePolicy {
  siteKey: string;
  mode: ProtectionMode;
  enabledApis: ApiFamily[];
  policyVersion: number;
  updatedAt: number;
}
```

Boundary: pure types only. No storage or browser API imports.

### `src/policy/site-key.ts`

Normalizes URL to site key.

- v1 acceptable key: origin, for conservative isolation.
- eTLD+1 grouping can be a later explicit option after review.
- Reject non-http(s) schemes by returning `null`.

Boundary: pure module. Unit tests cover ports, subdomains, opaque origins, `chrome://`, `file://`, `about:blank`.

### `src/policy/policy-engine.ts`

Inputs:

- normalized site key
- stored site policy
- extension global defaults
- API family

Outputs:

- `shouldInject`
- allowed API families
- mode
- policy version

Rules:

- Unknown site: `off`.
- Missing or invalid policy: `off`.
- `observe`: content gate may observe API access if implemented safely, but page-world perturbation disabled.
- `balanced`: enable only allowlisted families.
- `strict`: enable all reviewed families, still only for explicitly enabled sites.

Boundary: pure module. No direct storage, DOM, or Chrome API.

### `src/privacy/seed-store.ts`

Owns local salt lifecycle.

- Reads/writes salt in `chrome.storage.local`.
- Rotates salt when user clears all data.
- Never exposes raw salt outside privacy module.
- Does not export seed values to UI.

Boundary: extension context only. No content script import.

### `src/privacy/seed-derive.ts`

Derives per-site internal values from salt and site key with Web Crypto.

- Deterministic for same salt + site key + policy version.
- Does not use `Math.random`.
- Returns narrowly scoped derived parameters per API family, not a general seed object.

Boundary: extension context only. Returned parameters must be serializable without containing master salt.

### `src/privacy/audit-log.ts`

Local-only audit events:

```ts
export interface AuditEvent {
  id: string;
  siteKey: string;
  mode: ProtectionMode;
  apiFamily?: ApiFamily;
  eventType: "policy_changed" | "api_observed" | "patch_applied" | "patch_failed" | "data_cleared";
  policyVersion: number;
  createdAt: number;
}
```

Rules:

- No page URL path by default, only origin/site key.
- No raw fingerprint values.
- No seed/salt.
- No page text, selectors, cookies, localStorage, form data.
- Retention default: 7 days or max 500 events, whichever comes first.

### `src/injection/injection-controller.ts`

Runs in service worker.

- Checks current tab URL and policy before any injection.
- Requests optional host permission when user enables a site.
- Calls `chrome.scripting.executeScript` only for enabled sites.
- Injects content gate first; page patch only if required and allowed.
- Handles failures by logging `patch_failed` locally and not retrying in a loop.

Boundary: the only module that calls `chrome.scripting`.

### `src/injection/content-gate.ts`

Runs as content script on enabled sites only.

- Does not write secrets or debug markers to DOM.
- Does not create page-visible script tags pointing to extension URLs.
- Does not use `window.postMessage` for internal data.
- Can perform safe observation where isolation-world semantics are sufficient.
- For page-world patches, use `chrome.scripting.executeScript` with function injection from service worker where possible, not `web_accessible_resources`.

Boundary: no direct storage access except via extension messaging to service worker.

### `src/injection/page-patches/*.ts`

Patch modules are small and isolated by API family.

Rules:

- No imports from storage, policy, UI, or background modules.
- No console logs.
- No global debug flags.
- No DOM writes.
- No message listeners.
- Export one `installXPatch(params)` function per family.
- Return a minimal install result to extension context, not to page globals.

WebGL specific gate:

- `webgl.ts` starts as observe-only unless a separate review approves perturbation.
- Any implementation must include compatibility tests for common WebGL feature queries and rendering smoke tests.
- The spec deliberately avoids platform-specific evasion recipes.

### `src/background/message-router.ts`

Accepts messages from popup/options/content gate.

- Strict message schema validation.
- Reject messages from untrusted senders.
- No endpoint returns salt, seed, derived raw parameters, or full logs beyond user-requested summaries.

### `src/ui/popup/*`

Popup requirements:

- Shows current site key and mode.
- Offers Off / Observe / Balanced / Strict.
- Strict mode is visually marked as research mode.
- Provides a one-click disable for current site.
- Does not show seed or raw fingerprint values.

### `src/ui/options/*`

Options requirements:

- Manage enabled sites.
- View local audit summaries.
- Export settings without secrets by default.
- Clear all local data.
- Advanced debug panel is off by default and reads local logs only.

## Acceptance criteria, pass/fail

### A1: Default no injection

Pass:

- Fresh install, visit a test page, no `chrome.scripting.executeScript` call occurs until user enables the site.
- No DOM attributes, script tags, globals, console banners, or message listeners attributable to the extension appear on default-off sites.

Fail:

- Any default all-sites content script or page-world patch runs.

### A2: No page-accessible helper surface

Pass:

- `manifest.json` has no `web_accessible_resources`.
- Test page cannot load extension helper URLs.
- Code search finds no `postMessage("*")` or page-visible seed transfer.

Fail:

- Any helper script is exposed to `all_urls`, or extension internals cross page boundary through wildcard messages.

### A3: Secrets never enter DOM/page world

Pass:

- Automated tests scan DOM, dataset, `window` enumerable properties, message events and console output after enabling a site; no salt, seed, policy internals or stable debug tokens are present.

Fail:

- Any seed-like or salt-like internal value is observable by page script.

### A4: Policy engine is deterministic and fail-closed

Pass:

- Unit tests cover unknown site, invalid URL, invalid policy, storage failure, off/observe/balanced/strict decisions.
- All error paths return `off` or no injection.

Fail:

- Policy ambiguity causes injection by default.

### A5: Local-only privacy posture

Pass:

- Network instrumentation sees no outbound extension requests during install, browsing, policy changes, log viewing and data clearing.
- Logs contain only allowed fields.

Fail:

- Any telemetry, analytics, remote config, raw fingerprint value, page content or secret is recorded or sent.

### A6: Site rollback works

Pass:

- Disabling a site removes future injection for that site after refresh.
- Clearing all data removes policies, logs, salt and derived caches.

Fail:

- A site remains modified after mode is set to `off` and page refreshes.

## Testing plan by layer

### Static tests

- Manifest lint:
  - no `web_accessible_resources`
  - no `<all_urls>` default host permission
  - no remote script URLs
  - only approved permissions
- Source lint:
  - no `postMessage("*")`
  - no `dataset` writes in injection code
  - no `console.log` in page patches
  - no `Math.random` in seed derivation
  - no network APIs in extension runtime except test fixtures

### Unit tests

- `site-key.ts`: URL normalization and scheme rejection.
- `policy-engine.ts`: mode and API family decisions.
- `seed-derive.ts`: deterministic derivation without exposing salt.
- `audit-log.ts`: retention, redaction, allowed fields.
- `message-router.ts`: schema validation and rejection paths.

### Extension integration tests

- Load unpacked extension in Chromium with Playwright.
- Verify default-off sites receive no injection.
- Enable observe/balanced/strict for a test origin and verify only expected code paths run.
- Confirm disabling site stops injection after refresh.
- Confirm clear-data resets policies and salt.

### Page-observability tests

Run hostile test pages that attempt to inspect:

- DOM attributes and dataset.
- Added script/link tags.
- `window` globals and enumerable properties.
- `message` events.
- console output.
- extension resource URL loading.

Pass if no internal secrets or fixed extension markers are exposed.

### API behavior tests

- Canvas: same-origin stability, cross-site separation, no raw value logging.
- WebGL: observe-only in v1 unless reviewed; if perturbation is enabled later, require rendering smoke and consistency tests.
- Audio: offline context smoke, no buffer logging.
- Navigator: only allowlisted properties change, and disabling site restores native values after refresh.

### Compatibility smoke tests

Use a small curated set of public site categories without collecting account data:

- static content page
- login form page
- video playback page
- map/WebGL page
- document editor-like page
- shopping/cart-like page

Record only pass/fail and local notes, not user credentials or page content.

### Security regression tests

- No external network requests.
- No broad permissions.
- No seed/salt export.
- No page-visible helper channel.
- No accidental logging of sensitive state.

## Rollout plan

### Phase 0: Skeleton and policy engine

- Build manifest, storage adapter, policy types, site key normalization and unit tests.
- No patching yet.
- Done when fresh install is inert and tests prove default-off behavior.

### Phase 1: UI and local audit log

- Add popup/options for site policy management.
- Add local audit log with retention.
- Done when users can enable/disable a site and clear local data.

### Phase 2: Observe mode

- Add safe observation hooks where feasible.
- No perturbation.
- Done when local logs show API family access summaries without raw values.

### Phase 3: Balanced Canvas/Navigator

- Add reviewed low-surface page patch modules.
- Keep WebGL observe-only unless gate passes.
- Done when enabled test origin shows stable behavior and page-observability tests pass.

### Phase 4: Audio and optional strict mode

- Add Audio only after compatibility tests.
- Mark strict as research mode.
- Done when smoke tests do not show unacceptable breakage.

### Phase 5: WebGL decision gate

- Decide whether WebGL perturbation belongs in v1.
- If not approved, ship WebGL observe-only.
- If approved, ship behind strict mode only after security review.

## Rollback plan

- Per-site rollback: user sets current site to `Off`; injection stops after refresh.
- Per-family rollback: policy engine can disable one API family globally through local config if a release causes breakage.
- Release rollback: publish previous extension package version with same storage schema reader.
- Data rollback: options page `Clear all local data` removes salt, policies, logs and derived caches.
- Emergency kill local-only: a packaged default config can set risky API families to observe-only in the next release. No remote kill switch.

Storage migration rules:

- Migrations must be additive or reversible.
- Unknown future policy fields are ignored.
- If migration fails, extension falls back to all sites `off` and preserves old storage under a backup key for user export.

## Security/privacy review gates

### Gate 1: Manifest and permissions

Reviewer checks:

- No `web_accessible_resources`.
- No broad default host permissions.
- No remote code.
- Permission list maps to concrete code paths.

Blocks release if any forbidden manifest surface exists.

### Gate 2: Boundary review

Reviewer checks:

- Only `injection-controller.ts` calls `chrome.scripting`.
- Page patches do not import storage, policy or background modules.
- Content gate does not write secrets to DOM or use page-visible messaging.

Blocks release if seed/salt can cross into page-readable state.

### Gate 3: Local data review

Reviewer checks:

- Audit log schema contains no raw fingerprint values, page content, cookies, tokens or form data.
- Retention is enforced.
- Clear-data deletes salt, site policies, logs and derived caches.

Blocks release if logs can reconstruct browsing content beyond enabled site keys and API categories.

### Gate 4: Network review

Reviewer checks:

- Static search for network APIs.
- Runtime network monitor during core flows.
- No telemetry, analytics, remote config or update pings outside browser extension platform update.

Blocks release if extension code sends outbound data.

### Gate 5: Abuse-resistance review

Reviewer checks:

- Docs and UI describe privacy research and defensive use.
- No platform-specific bypass guidance.
- No presets named after protected services or risk systems.
- Strict mode is framed as research mode, not stealth mode.

Blocks release if product language or examples encourage evasion of anti-abuse systems.

### Gate 6: Compatibility review

Reviewer checks:

- Default-off behavior.
- One-click per-site disable.
- Smoke tests across site categories.
- Known limitations documented in user-facing docs.

Blocks release if a common breakage cannot be disabled without removing the extension.

## Effort estimate by component

- Project skeleton, build tooling, MV3 manifest: 1-2 days.
- Policy engine, site key normalization, storage adapter: 2-3 days.
- Seed derivation and local privacy storage: 1-2 days.
- Popup/options UI: 3-5 days.
- Local audit log and retention: 1-2 days.
- Injection controller and content gate: 2-4 days.
- Canvas patch with tests: 3-5 days.
- Navigator patch with tests: 2-4 days.
- Observe mode instrumentation: 2-4 days.
- Audio patch with tests: 3-5 days.
- WebGL perturbation research gate: 5-10 days, may result in observe-only for v1.
- Static, unit, extension and page-observability test harness: 5-8 days.
- Security/privacy review and fixes: 3-6 days.
- Documentation and release packaging: 2-3 days.

MVP estimate: 3-4 weeks for default-off, policy engine, UI, local logs, observe mode, and limited Canvas/Navigator balanced mode.  
Security-complete v1 estimate: 5-7 weeks depending on Audio/WebGL decisions.

## Open questions

1. Should site policy key be strict origin for v1, or should users be allowed to opt into eTLD+1 grouping?
2. Should WebGL ship as observe-only in v1 by default, with perturbation deferred until separate review?
3. What is the minimum browser version target for `chrome.scripting.executeScript` function injection behavior?
4. Should audit logs be stored in `chrome.storage.local` or extension-owned IndexedDB for easier retention and pagination?
5. Should exported settings intentionally exclude site list by default, since the list itself can reveal browsing interests?
6. What exact public test pages are acceptable for compatibility smoke tests without collecting account or personal data?
7. Should strict mode require an advanced setting unlock to avoid casual misuse?
8. How should docs phrase limitations so users understand this reduces passive fingerprinting surface but does not promise anonymity?
