# 部署配置指南（prepare）

本项目基于微信小程序云开发，集成腾讯云 ASR（语音转写）、腾讯云 OCR（通用印刷体识别）与 OpenAI 兼容格式的 LLM API（面试评估、转写格式化、岗位需求清洗、面试题生成、岗位匹配分析）。

**所有密钥均不存放在代码中**：腾讯云密钥与 LLM API Key 通过云开发控制台的「云函数环境变量」注入，前端代码不含任何密钥。clone 本项目后，按本文档完成以下配置即可运行。

---

## 一、配置项总览

| 配置项 | 配置位置 | 用途 | 是否必填 |
| --- | --- | --- | --- |
| 小程序 AppID | `project.config.json` → `appid` | 微信开发者工具识别项目 | 必填（测试可用 `touristappid`） |
| 云开发环境 ID | `miniprogram/app.js` → `env`（共 2 处） | 前端 `wx.cloud.init` 指定云环境 | 必填 |
| `tencent_cloud_id` | 云函数环境变量 | 腾讯云 API SecretId（ASR + OCR 共用） | 必填 |
| `tencent_cloud_key` | 云函数环境变量 | 腾讯云 API SecretKey（ASR + OCR 共用） | 必填 |
| `llm_api_key` | 云函数环境变量 | LLM API 密钥（Bearer Token） | 必填 |
| `llm_api_url` | 云函数环境变量 | LLM API 地址（OpenAI 兼容格式） | 可选，缺省时用前端设置页传入值 |
| `llm_model` | 云函数环境变量 | LLM 模型名称 | 可选，缺省时用前端设置页传入值 |

> 环境变量作用范围：以下环境变量配置在 **quickstartFunctions** 云函数上（ASR / OCR / LLM 均由该函数承载）。`userFunctions`、`pointsFunctions` 无需任何环境变量。

---

## 二、前置准备

1. **微信小程序 AppID**
   - 在 [微信公众平台](https://mp.weixin.qq.com/) 注册小程序，于「开发管理 → 开发设置」中获取 AppID。
   - 仅本地体验可使用测试号（`touristappid`），但云开发能力需要正式 AppID。

2. **开通微信云开发**
   - 微信开发者工具中打开项目，点击工具栏「云开发」按钮开通，创建一个云环境并记录**环境 ID**（格式如 `cloud1-xxxxxxxx`）。

3. **腾讯云 API 密钥（SecretId / SecretKey）**
   - 在 [腾讯云访问管理 CAM](https://console.cloud.tencent.com/cam/capi) 创建密钥。
   - 确保该密钥所属账号已开通 **语音识别 ASR** 与 **文字识别 OCR** 服务（通用印刷体识别接口 `GeneralBasicOCR`）。

4. **LLM API Key**
   - 任意 OpenAI 兼容格式（`/chat/completions`）的大模型服务均可，默认按 DeepSeek 配置。
   - DeepSeek 申请地址：https://platform.deepseek.com/ ，API 地址为 `https://api.deepseek.com/v1/chat/completions`。

---

## 三、配置步骤

### 步骤 1：填写小程序 AppID

编辑 `project.config.json`，将占位值替换为你自己的 AppID：

```json
"appid": "wx0000000000000000"
```

### 步骤 2：填写云开发环境 ID

编辑 `miniprogram/app.js`，将 **两处** 占位值替换为你的云开发环境 ID：

```js
env: "your-cloud-env-id"
```

> 环境 ID 获取方式：微信开发者工具 → 顶部工具栏「云开发」→ 云开发控制台 → 概览页。

### 步骤 3：部署云函数

共 3 个云函数，位于 `cloudfunctions/` 目录。在微信开发者工具中，对每个函数目录右键选择 **「创建并部署：云端安装依赖（不上传 node_modules）」**：

| 云函数 | 职责 | 运行时配置（已写入各自 `config.json`，部署后确认生效） |
| --- | --- | --- |
| `quickstartFunctions` | 用户信息、ASR 转写、OCR 识别、LLM 调用 | Nodejs16 / 512MB / 超时 60s |
| `userFunctions` | 用户注册、每周登录奖励 | Nodejs16 / 128MB / 超时 20s |
| `pointsFunctions` | 积分查询、奖励、扣除 | Nodejs16 / 256MB / 超时 60s |

> 依赖由云端按 `package.json` 自动安装（`wx-server-sdk`、`tencentcloud-sdk-nodejs-asr`、`tencentcloud-sdk-nodejs-ocr`），无需本地 `npm install`。

### 步骤 4：配置云函数环境变量

进入云开发控制台 → 云函数 → **quickstartFunctions** → 配置 → 环境变量，添加：

| 变量名 | 示例值 | 说明 |
| --- | --- | --- |
| `tencent_cloud_id` | `AKIDxxxxxxxxxxxxxxxx` | 腾讯云 SecretId |
| `tencent_cloud_key` | `xxxxxxxxxxxxxxxx` | 腾讯云 SecretKey |
| `llm_api_key` | `sk-xxxxxxxxxxxxxxxx` | LLM API 密钥 |
| `llm_api_url` | `https://api.deepseek.com/v1/chat/completions` | 可选；不配置时由前端设置页提供 |
| `llm_model` | `deepseek-v4-flash` | 可选；不配置时由前端设置页提供 |

> 修改环境变量后需**重新部署（或等待配置生效）**再调用。云函数读取顺序为：环境变量优先，缺省时回退到前端传入的 `llmApiUrl` / `llmModel`（密钥无回退，只能来自环境变量）。

### 步骤 5：数据库集合（无需手动创建）

以下集合由云函数在首次调用时自动创建：

| 集合 | 说明 |
| --- | --- |
| `users` | 用户信息与积分余额（`currentPoints` / `totalPoints` 等），新用户注册赠送 60 积分 |
| `points_logs` | 积分变动日志（奖励 / 扣除记录） |
| `sales` | quickstart 演示集合（增删改查示例，可忽略） |

### 步骤 6：云存储（无需手动配置）

录音文件通过 `wx.cloud.uploadFile` 直接上传到当前云环境的默认存储桶，云函数内通过 `cloud.getTempFileURL` 换取临时链接后交给腾讯云 ASR 识别。

---

## 四、前端可选配置（设置页）

小程序「设置」页可调整以下参数，保存在本地缓存（`apiConfig`），默认值见 `miniprogram/config/config.js`：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `llmApiUrl` | `https://api.deepseek.com/v1/chat/completions` | LLM API 地址（云函数未配置 `llm_api_url` 时生效） |
| `llmModel` | `deepseek-v4-flash` | 模型名称（云函数未配置 `llm_model` 时生效） |
| `asrRegion` | `ap-guangzhou` | 腾讯云 ASR/OCR 地域 |
| `asrEngineModelType` | `16k_zh` | ASR 引擎模型类型 |
| `asrSpeakerDiarization` | `true` | 是否开启说话人分离 |
| `asrSpeakerNumber` | `2` | 说话人数量 |

> 设置页**不提供**任何密钥输入项，密钥统一由云函数环境变量管理。

---

## 五、验证清单

1. 开发者工具编译无报错，`app.js` 中环境 ID 已替换且 `wx.cloud.init` 成功。
2. 进入小程序自动触发微信授权登录，`users` 集合出现新用户记录且初始积分为 60。
3. 上传录音并转写：云函数日志中无「缺少腾讯云密钥」报错，能返回转写文本。
4. 触发面试评估：能返回 JSON 评估结果；若提示「缺少 LLM API 密钥」，检查 `llm_api_key` 环境变量是否配置在 `quickstartFunctions` 上并已生效。
5. 岗位需求图片 OCR：能识别图片文字并生成清洗后的岗位需求文本。

---

## 附：敏感信息说明

- 代码仓库中不包含任何真实密钥；`project.config.json` 的 AppID 与 `app.js` 的环境 ID 均为占位值。
- `project.private.config.json` 已加入 `.gitignore`，该文件为开发者工具本地私有配置，请勿提交。
- 历史上的真实密钥已全部迁移至云开发控制台环境变量，若曾泄露请及时在腾讯云 / LLM 平台重置。
