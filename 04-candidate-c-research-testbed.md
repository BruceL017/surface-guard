# 候选开发文档 C: 指纹研究测试台优先

状态: Draft  
负责人: Spec subagent C  
取向: 研究与可测性优先  
目标仓库方向: 透明的隐私研究 / 防指纹浏览器扩展  
非目标: 规避 anti-sybil、绕过风控、面向真实站点的反检测工具

## Problem & Why now

用户想从头打造一个类似 `juu17/browser-fingerprint-shuffler` 的 Chrome MV3 扩展。逆向和安全审查已经确认该仓库没有发现后门、外联或恶意 payload，但它的工程风险不在“有没有恶意”，而在“扰动是否真实生效、是否稳定、是否可解释、是否会被页面轻易识别、是否会误伤正常网页”。

现有背景暴露了几个关键问题:

- 指纹修改可能只发生在 content-script 隔离世界，真实页面读取到的仍是原值。
- WebGL page-world patch 方式高度可检测，且仓库存在 `postMessage("*")` WebGL oracle、dataset 暴露 seed、`web_accessible_resources` 对 `all_urls` 开放等边界问题。
- 全站默认注入会放大误伤面积，也让每个页面都成为测试和审计对象。
- 如果先做扩展功能而没有实验基线，后续任何“保护有效”“稳定”“不会破站”的判断都会变成主观感受。

因此候选 C 的核心建议是: 第一阶段不要急着产品化扩展 UI，也不要追求覆盖真实网站。先构建本地 fingerprint lab，用测试页面、Playwright 自动化、基线采集、差异报告和 hook 可靠性验证，把每个 surface 的“是否生效、在哪里生效、是否稳定、是否误伤”量化出来。只有测试台能稳定回答这些问题后，再进入扩展功能实现。

## Success metrics

1. 本地 lab 覆盖 Canvas、WebGL、Audio、Navigator 四类 surface，每类至少有 3 个独立 probe，且能分别在主世界和隔离世界采集结果。
2. Playwright 自动化能在同一浏览器版本下稳定复现实验: 同 origin 同 seed 的指纹输出 20 次运行内一致率达到 100%，不同 origin 输出差异可被报告捕获。
3. 差异报告能明确标出每个 probe 的 `baseline`、`withExtension`、`mainWorld`、`isolatedWorld`、`expectedChanged`、`actualChanged`、`stability`、`notes`。
4. 第一阶段所有安全边界检查可自动化失败: 禁止 `postMessage("*")`、禁止 dataset 暴露 seed、禁止宽泛 `web_accessible_resources`、禁止默认全站注入策略进入发布构建。
5. 扩展最小原型通过 lab 验证后，至少 95% 的本地静态兼容性页面无 JS error、无 console error、无渲染中断。

## Scope: in / out

### In

- 建一个本地 fingerprint lab，优先服务研究、回归测试和安全审计。
- 写本地测试页面，覆盖 Canvas、WebGL、Audio、Navigator 的常见读取方式。
- 写 Playwright 自动化，能启动干净 profile、安装本地扩展、采集 baseline、采集启用扩展后的数据。
- 写差异报告生成器，把实验输出转成 JSON 和 Markdown。
- 建立主世界 / 隔离世界对照，明确 content script patch 是否真正影响页面脚本。
- 定义最小扩展骨架，便于 lab 安装和验证，但不急于做完整用户 UI。
- 建立安全 / 隐私 review gate，防止已知弱点被重新引入。

### Out

- 不做真实网站绕过测试，不编写针对具体风控厂商、登录流程、反作弊系统的适配逻辑。
- 不提供降低可检测性的对抗技巧，不把“被真实站点难以识别”作为验收目标。
- 不做 anti-sybil、账号风控绕过、爬虫隐身、批量注册等用途的功能。
- 第一阶段不做完整产品化 UI，只保留开发者可用的最小开关和实验配置。
- 不追求覆盖所有浏览器，第一阶段限定 Chromium / Chrome MV3。
- 不从审计仓库复制代码。可以吸收教训，但新项目从可测架构开始。

## Verified current state / lessons from audited repo

验证日期: 2026-07-06  
来源: 已完成的逆向和安全审查结论。

| 观察项 | 当前结论 | 对新项目的约束 |
|---|---|---|
| 恶意行为 | 未发现后门、外联、恶意 payload | 不把该仓库定性为恶意样本，重点转向工程和隐私边界 |
| 扩展模型 | Chrome MV3，storage salt + per-origin seed | 保留 per-origin 隔离思路，但 seed 管理必须不可被页面读取 |
| Canvas / Audio / Navigator | 可能只改 content-script 隔离世界 | lab 必须同时测主世界和隔离世界，不能只看扩展内部结果 |
| WebGL | page-world patch 高度可检测 | 新项目不得以“隐身对抗”为目标，只验证生效性和兼容性 |
| 注入范围 | 全站注入 | 默认改为显式 allowlist / lab-only；发布前必须有作用域审查 |
| `web_accessible_resources` | 对 `all_urls` 开放 | 新项目默认最小化资源暴露，禁止宽泛匹配进入发布构建 |
| 消息通信 | `postMessage("*")` WebGL oracle | 禁止 wildcard targetOrigin；消息通道必须绑定来源和类型 |
| seed 暴露 | seed 通过 dataset 暴露 | seed 不得进入 DOM、dataset、window 可枚举属性或页面消息 |

关键经验:

1. “扩展里算出了扰动值”不等于“真实页面看到扰动值”。必须用页面主世界脚本验证。
2. “每次都变化”不是成功。防指纹研究更需要同一上下文稳定、跨上下文可控差异、可解释报告。
3. “全站生效”在早期是风险，不是能力。先在 lab 和 allowlist 中验证。
4. 对抗真实风控不是本项目方向。项目应该透明地服务隐私研究、教育和防指纹效果评估。

## Research questions and measurement plan

### Research questions

1. 主世界页面脚本读取 Canvas / WebGL / Audio / Navigator 时，扩展 hook 是否真实影响返回值？
2. 同一 origin、同一 profile、同一 salt 下，扰动结果是否稳定？
3. 不同 origin 的扰动是否可区分，同时不泄露全局 seed 或跨站关联信息？
4. 每个 surface 的扰动是否会破坏常见页面功能，比如 canvas 渲染、WebGL 初始化、AudioContext 生命周期、navigator 基本字段读取？
5. 哪些 surface 更适合第一版扩展实现，哪些应该只保留为研究 probe？
6. 哪些安全边界可以被静态检查或自动化测试捕获？

### Measurement plan

| 指标 | 采集方式 | 通过标准 | 失败处理 |
|---|---|---|---|
| Hook 生效性 | Playwright 在页面主世界执行 probe | 目标 surface 的 `actualChanged` 与预期一致 | 标记该 surface 不可发布，回到实现层修正 |
| 世界一致性 | 同一 probe 在 main world / isolated world 双采样 | 报告能区分两者，且不会把 isolated-only 误判为成功 | 禁止进入功能阶段 |
| 稳定性 | 同 origin 连续 20 次采样 | 指纹摘要一致率 100% | 检查 seed、时序、浮点扰动和异步初始化 |
| Origin 隔离 | `lab-a.test` 与 `lab-b.test` 对照 | 同 surface 输出不同，且报告不暴露 seed | 检查 seed 派生和存储边界 |
| 兼容性 | 本地静态页面套件 + console/error 采集 | 95% 页面无 error，无关键渲染中断 | 将相关 surface 降级为实验-only |
| 安全边界 | 静态扫描 + 单元测试 | 禁止项全部为 0 | 阻塞合并 |

### 实验输出格式

建议每次运行生成:

- `artifacts/fingerprint-runs/<timestamp>/raw/*.json`
- `artifacts/fingerprint-runs/<timestamp>/summary.json`
- `artifacts/fingerprint-runs/<timestamp>/report.md`

`summary.json` 建议结构:

```json
{
  "runId": "2026-07-06T06-00-00Z",
  "browser": {"name": "chromium", "version": "recorded-by-runner"},
  "extension": {"enabled": true, "commit": "local-sha"},
  "origins": ["http://lab-a.test:3000", "http://lab-b.test:3000"],
  "surfaces": [
    {
      "surface": "canvas",
      "probe": "toDataURL-basic",
      "world": "main",
      "expectedChanged": true,
      "actualChanged": true,
      "stableRuns": 20,
      "stabilityRate": 1,
      "notes": []
    }
  ],
  "securityChecks": {
    "wildcardPostMessage": false,
    "seedExposedToDom": false,
    "wideWebAccessibleResources": false
  }
}
```

## User stories, Given/When/Then

### Story 1: 研究者采集无扩展基线

Given 我在本地启动 fingerprint lab  
When 我运行 `pnpm lab:baseline`  
Then 系统为 Canvas、WebGL、Audio、Navigator 生成 baseline JSON  
And 报告记录浏览器版本、origin、profile 路径、probe 名称和采样次数  
And 不需要安装扩展也能完成采集

### Story 2: 研究者验证扩展 hook 是否影响主世界

Given 我已经构建本地 MV3 扩展  
And fingerprint lab 正在运行两个本地 origin  
When 我运行 `pnpm lab:with-extension`  
Then Playwright 安装扩展并在页面主世界执行 probes  
And 报告展示 main world 与 isolated world 的结果对照  
And 如果只有 isolated world 改变，测试失败

### Story 3: 开发者检查稳定性

Given 同一个 origin、同一个 profile、同一个扩展配置  
When 我连续运行 20 次同一组 probes  
Then 每个声明为稳定的 surface 输出摘要必须完全一致  
And 任意不稳定项在 `report.md` 中列为 blocking failure

### Story 4: 开发者检查 origin 隔离

Given lab 同时提供 `lab-a.test` 和 `lab-b.test`  
When 我在两个 origin 上运行同一 probe  
Then 报告显示同一 surface 在两个 origin 的扰动结果不同  
And 报告不得输出 seed、salt 或可复用的派生材料

### Story 5: 安全 reviewer 阻止已知弱点回归

Given 有人修改扩展注入、消息通信或资源声明  
When CI 运行安全边界检查  
Then 出现 `postMessage("*")`、DOM seed 暴露、宽泛 `web_accessible_resources`、默认全站注入时测试失败  
And 失败信息指向具体文件和规则

## Research/testbed architecture

第一阶段架构以 lab 为中心，扩展只是被测对象。

```mermaid
flowchart LR
  A["Playwright runner"] --> B["Local lab server"]
  A --> C["Chrome profile manager"]
  A --> D["MV3 extension loader"]
  B --> E["Probe pages"]
  E --> F["Main world probes"]
  E --> G["Isolated world bridge"]
  A --> H["Raw result collector"]
  H --> I["Diff engine"]
  I --> J["JSON summary"]
  I --> K["Markdown report"]
  I --> L["Pass/fail gates"]
```

### 模块边界

- `lab/server`: 只负责提供本地测试页面和多 origin host，不包含扩展逻辑。
- `lab/probes`: 只定义采集 surface 的测试代码，避免夹带产品逻辑。
- `lab/runner`: 只负责 Playwright 编排、profile 管理、扩展安装、结果收集。
- `lab/report`: 只负责 baseline 对比、稳定性计算、报告输出。
- `extension`: 只实现最小 MV3 被测功能，不能依赖 lab 内部对象。
- `security`: 只做静态规则和边界检查，作为 CI gate。

### 主世界 / 隔离世界对照

测试台必须显式采集两条路径:

1. Main world: 页面自身脚本直接读取浏览器 API。它代表真实网页能看到什么。
2. Isolated world: content script 读取同样 API。它只代表扩展隔离环境能看到什么。

报告规则:

- `mainChanged=true` 且 `isolatedChanged=true`: 可能生效，继续看稳定性和兼容性。
- `mainChanged=false` 且 `isolatedChanged=true`: 失败，说明 hook 可能只影响隔离世界。
- `mainChanged=true` 且兼容性失败: 失败，说明扰动破坏页面行为。
- 任意路径暴露 seed / salt: 安全失败。

## Implementation details with concrete files and module boundaries

以下是建议的后续实现文件。本文档只创建 spec，不创建这些文件。

| 路径 | 边界 | 说明 |
|---|---|---|
| `package.json` | scripts | 增加 `lab:baseline`、`lab:with-extension`、`lab:report`、`test:security` |
| `playwright.config.ts` | test config | 配置 Chromium、trace、artifact 输出目录 |
| `lab/server/index.ts` | local server | 启动本地测试页面，支持至少两个 origin |
| `lab/server/hosts.ts` | origin setup | 定义 `lab-a.test`、`lab-b.test` 或等价本地 host |
| `lab/pages/index.html` | probe host | 加载 probe harness，不包含扩展实现细节 |
| `lab/probes/canvas.ts` | probe | Canvas 读取、摘要和错误采集 |
| `lab/probes/webgl.ts` | probe | WebGL 参数读取和渲染摘要，避免攻击性反检测逻辑 |
| `lab/probes/audio.ts` | probe | AudioContext 离线渲染摘要和生命周期错误 |
| `lab/probes/navigator.ts` | probe | Navigator 字段快照和类型检查 |
| `lab/probes/types.ts` | contracts | `ProbeResult`、`SurfaceName`、`WorldName` 类型 |
| `lab/runner/profile.ts` | runner | 创建 / 清理临时 Chrome profile |
| `lab/runner/extension.ts` | runner | 加载本地 MV3 扩展，记录扩展 ID |
| `lab/runner/collect.ts` | runner | 在 main world / isolated world 执行采集 |
| `lab/runner/run-baseline.ts` | command | 无扩展 baseline 采集入口 |
| `lab/runner/run-with-extension.ts` | command | 安装扩展后的采集入口 |
| `lab/report/diff.ts` | report | baseline 与扩展结果对比 |
| `lab/report/stability.ts` | report | 多次运行稳定性计算 |
| `lab/report/render-markdown.ts` | report | 输出 `report.md` |
| `lab/security/static-rules.ts` | security | 检查禁止项: wildcard message、seed DOM 暴露、宽泛资源声明 |
| `tests/lab/*.spec.ts` | automated tests | Playwright E2E 和报告断言 |
| `extension/manifest.json` | extension | MV3 最小权限、最小 host scope、最小资源暴露 |
| `extension/src/background.ts` | extension | salt 初始化、origin 配置、受控消息处理 |
| `extension/src/content.ts` | extension | content script 注入协调，不保存敏感派生值到 DOM |
| `extension/src/page-hook.ts` | extension | 页面主世界 hook 的最小实验实现 |
| `extension/src/seed.ts` | extension | per-origin seed 派生，不暴露给页面 |
| `extension/src/surfaces/*.ts` | extension | 各 surface 的实验扰动模块 |
| `docs/research/measurement.md` | docs | 记录实验方法、指标定义、限制 |
| `docs/security/privacy-gates.md` | docs | 记录安全边界和 review checklist |

### 推荐命令

```bash
pnpm lab:baseline
pnpm lab:with-extension
pnpm lab:report -- --run artifacts/fingerprint-runs/<timestamp>
pnpm test:security
pnpm test
```

### 数据契约

`ProbeResult` 建议字段:

```ts
type WorldName = "main" | "isolated";
type SurfaceName = "canvas" | "webgl" | "audio" | "navigator";

interface ProbeResult {
  surface: SurfaceName;
  probe: string;
  origin: string;
  world: WorldName;
  ok: boolean;
  valueHash: string;
  valueShape: Record<string, string | number | boolean | null>;
  errors: string[];
  durationMs: number;
}
```

`valueShape` 只能保存结构化摘要，不保存 seed、salt、完整高熵原始值或可直接复用的浏览器唯一标识。

### 扩展实现边界

- `background.ts` 可以读取 extension storage，但页面脚本不能直接获得 seed / salt。
- `seed.ts` 只输出给扩展内部 surface 模块使用的派生材料，不写入 DOM、dataset、window 属性或 `postMessage` payload。
- `page-hook.ts` 是实验性边界，所有行为必须能被 lab 证明是否影响 main world。
- `manifest.json` 默认只允许 lab origin。扩大 host permissions 必须经过 review gate。
- `web_accessible_resources` 默认为空或最小化，只允许确有必要的 hook bundle，并限制 matches 到 lab origin。

## Acceptance criteria, pass/fail

1. `pnpm lab:baseline` 能在无扩展状态下生成 `summary.json` 和 `report.md`，包含四类 surface 的 baseline。
2. `pnpm lab:with-extension` 能加载本地 MV3 扩展，并生成同格式结果。
3. 报告必须区分 `main` 和 `isolated` 两个 world。任何 isolated-only 改动都判定为失败。
4. 同 origin 同 profile 连续 20 次运行，声明稳定的 probe `valueHash` 必须完全一致。
5. 两个本地 origin 的 per-origin 输出必须不同，且报告不包含 seed、salt、派生 key 或完整高熵原始值。
6. `pnpm test:security` 在发现 `postMessage("*")`、DOM seed 暴露、宽泛 `web_accessible_resources`、默认全站注入时失败。
7. 第一版扩展 manifest 不请求 `<all_urls>` 默认 host permission，不把所有页面作为默认注入范围。
8. 本地兼容性页面套件中至少 95% 无 console error、page error、渲染中断。
9. 文档明确声明项目用途和非用途: 隐私研究 / 防指纹评估，不支持真实站点风控绕过。
10. CI 中 lab 测试、报告生成、security gate 至少能在 headless Chromium 下通过。

## Testing plan by layer

| Layer | What | Count / target |
|---|---|---|
| Unit | `lab/report/diff.ts` 对 changed / unchanged / missing probe 的判断 | +8 |
| Unit | `lab/report/stability.ts` 对 20 次采样一致率计算 | +6 |
| Unit | `extension/src/seed.ts` per-origin 派生稳定性和隔离性 | +6 |
| Unit | `lab/security/static-rules.ts` 禁止项扫描 | +8 |
| Integration | baseline run 生成完整 artifact | +2 |
| Integration | with-extension run 生成完整 artifact | +2 |
| Integration | main world / isolated world 对照失败用例 | +3 |
| E2E | Chromium 加载本地 MV3 扩展，访问两个 lab origin | +2 |
| E2E | 兼容性静态页面套件无 error | +5 页面起步 |
| Docs check | `docs/research/measurement.md` 与输出字段一致 | +1 |

### 必须保留的失败夹具

- 一个只改 isolated world 的假 hook，用来证明 lab 会失败。
- 一个向 DOM 写入 seed 的假实现，用来证明 security gate 会失败。
- 一个 `postMessage("*")` 的假实现，用来证明 security gate 会失败。
- 一个 `<all_urls>` 默认注入 manifest 片段，用来证明 manifest gate 会失败。

## Rollout plan

### Phase 0: 项目边界与文档

- 创建 README 中的用途声明和非用途声明。
- 明确第一阶段只支持本地 lab origin。
- 定义报告格式和安全 gate。

验收: 文档合并前 review 通过，无实现代码也能让贡献者理解边界。

### Phase 1: Fingerprint lab baseline

- 实现 lab server、probe pages、baseline runner。
- 支持 Canvas、WebGL、Audio、Navigator 的 baseline 采集。
- 输出 JSON 和 Markdown 报告。

验收: 无扩展时 baseline 稳定可重复。

### Phase 2: Main / isolated world 对照

- 实现 Playwright 双路径采集。
- 加入 isolated-only 失败夹具。
- 报告中明确标注 world 对照。

验收: 只改 isolated world 的实现无法通过。

### Phase 3: 最小 MV3 扩展原型

- 实现最小 manifest、background、content、page hook 实验链路。
- 默认只对 lab origin 生效。
- seed 不进入 DOM 或页面消息。

验收: 扩展能被 lab 加载并产生可解释差异。

### Phase 4: 稳定性、兼容性、安全 gate

- 加入 20 次稳定性运行。
- 加入本地兼容性页面。
- 加入静态 security gate。

验收: CI 能一键跑完，失败信息可定位到 surface / probe / 文件。

### Phase 5: 决定产品化范围

- 基于 lab 数据决定哪些 surface 进入第一版用户功能。
- 再设计 UI、权限请求、默认策略、用户文案。

验收: 没有 lab 证据的 surface 不进入默认启用。

## Rollback plan

- 如果 lab 输出不稳定: 回滚到 baseline-only，不继续扩展功能实现。
- 如果某个 surface 误伤兼容性页面: 将该 surface 标记为 experimental，默认禁用。
- 如果 security gate 发现 seed 暴露或宽泛资源暴露: 阻塞合并，回滚相关 manifest / messaging / hook 改动。
- 如果 main world 验证失败: 回滚该 hook 实现，不允许用 isolated world 结果作为替代。
- 如果扩展原型导致浏览器启动或页面加载不稳定: 保留 lab 和报告模块，移除扩展加载步骤，重新缩小实现。

最小回滚单位:

1. `extension/src/surfaces/<surface>.ts`: 单 surface 回滚。
2. `extension/src/page-hook.ts`: 页面 hook 总开关回滚。
3. `extension/manifest.json`: 权限和资源暴露回滚。
4. `lab/runner/extension.ts`: 扩展加载逻辑回滚，不影响 baseline lab。

## Security/privacy review gates

### 合并前必须检查

- `manifest.json` 不得默认使用 `<all_urls>` host permission。
- `content_scripts.matches` 不得默认全站注入。
- `web_accessible_resources.matches` 不得对 `all_urls` 或等价宽泛范围开放。
- 不得出现 `postMessage("*")`。
- 页面消息必须有固定 schema、来源校验和最小数据字段。
- seed、salt、派生材料不得写入 DOM、dataset、localStorage、sessionStorage、window 可枚举属性、console log、报告 artifact。
- 报告只能保存摘要，不保存可复用的完整高熵原始值。
- README 和 docs 必须声明非用途: 不支持 anti-sybil 或风控绕过。

### 发布前必须检查

- 权限请求有用户可理解的解释。
- 默认作用域是 off 或 allowlist，不是全站。
- 任意 surface 启用都有 lab 数据支持。
- 所有实验-only surface 在 UI 或配置中默认禁用。
- 公开文档不包含用于绕过真实站点检测的步骤、指标或策略。

### 安全 review 输出

每次 review 生成:

- 变更范围: 哪些文件影响权限、消息、seed、hook。
- 风险等级: blocking / warning / accepted。
- 证据: 对应测试、报告路径、静态扫描结果。
- 决策: 是否允许进入下一阶段。

## Effort estimate by component

| Component | Effort | 说明 |
|---|---:|---|
| 项目边界文档与用途声明 | 0.5 天 | README、非用途、贡献者安全提示 |
| Lab server 与多 origin 支持 | 1 天 | 本地页面、host 配置、启动脚本 |
| Probe 契约和四类 baseline probes | 2 天 | Canvas、WebGL、Audio、Navigator |
| Playwright runner 与 profile 管理 | 1.5 天 | 干净 profile、扩展加载、artifact 输出 |
| Main / isolated world 对照 | 1.5 天 | 双路径采集、失败夹具、报告字段 |
| Diff / stability / Markdown report | 1.5 天 | JSON summary、稳定性统计、可读报告 |
| 最小 MV3 扩展原型 | 2 天 | manifest、background、content、page hook、seed |
| Security static gates | 1 天 | 禁止项扫描和测试夹具 |
| 兼容性页面套件 | 1 天 | 本地静态页面、error 采集 |
| CI wiring | 0.5 天 | headless Chromium、artifact 保存 |
| 文档: measurement + privacy gates | 1 天 | 实验方法、限制、review checklist |

总计: 13.5 个工程日。  
建议拆分为 4 个可合并 PR: lab baseline、world 对照、最小扩展原型、security/compat gates。

## Open questions

1. 第一阶段是否只支持 Chrome stable，还是也要记录 Chromium bundled 版本作为固定实验环境？
2. 本地多 origin 用 `lab-a.test` / `lab-b.test` hosts 文件，还是用不同 localhost 端口模拟 origin？
3. 报告 artifact 是否进入 git ignore，仅在 CI 作为 build artifact 保存？
4. 第一版是否允许任何 surface 默认启用，还是全部保持 lab-only 直到完成产品 spec？
5. seed 派生是否需要第三方密码学 review，还是第一阶段使用 Web Crypto 标准 API 并由单元测试约束？
6. 是否需要专门的伦理使用政策文件，例如 `docs/acceptable-use.md`？
7. 兼容性页面套件应该先覆盖哪些页面类型: canvas-heavy、WebGL demo、audio app、普通表单、SPA 路由？
8. 是否需要把审计过的原仓库作为 test fixture 参考，还是完全不引入其代码和文件？

