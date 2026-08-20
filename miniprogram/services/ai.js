/**
 * AI面试评估服务
 * 通过云函数直接调用大模型 API，同步返回结果
 */

const config = require('../config/config')

/**
 * 调用云函数（底层：wx.cloud.callFunction 包装）
 * @param {string} type 云函数动作类型
 * @param {Object} data 附加参数
 * @returns {Promise<Object>}
 */
function callCloudFunction(type, data = {}) {
  console.log('[callCloudFunction] 发起调用:', type)
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'quickstartFunctions',
      data: { type, ...data },
      success: (res) => {
        const result = res.result || {}
        console.log('[callCloudFunction] 收到响应:', type, result.success ? '成功' : '失败')
        if (result.success) {
          resolve(result)
        } else {
          const err = new Error(result.errMsg || '云函数调用失败')
          if (result.errCode) {
            err.code = result.errCode
          }
          reject(err)
        }
      },
      fail: (err) => {
        console.error('[callCloudFunction] SDK层失败:', type, err.errMsg || err.message)
        reject(new Error('云函数调用失败：' + (err.errMsg || err.message)))
      }
    })
  })
}

/**
 * 带重试的云函数调用（针对 SDK 层轮询超时(-404012)自动重试）
 * 微信 SDK 在连续调用同一云函数时，前一调用的轮询连接可能未完全释放，
 * 导致后续调用在 SDK 层直接失败，请求未到达云函数。
 * @param {string} type 云函数动作类型
 * @param {Object} data 附加参数
 * @param {number} maxRetries 最大重试次数（默认1次）
 * @returns {Promise<Object>}
 */
function callCloudFunctionWithRetry(type, data = {}, maxRetries = 1) {
  const attempt = (retriesLeft) => {
    return callCloudFunction(type, data).catch((err) => {
      const isPollingTimeout = err.message && (
        err.message.includes('polling') ||
        err.message.includes('404012') ||
        err.message.includes('timeout')
      )
      if (retriesLeft > 0 && isPollingTimeout) {
        console.warn(
          '[callCloudFunction] ' + type + ' 轮询超时，剩余重试' + retriesLeft + '次，等待1秒后重试...'
        )
        return new Promise((resolve) => setTimeout(resolve, 1000))
          .then(() => attempt(retriesLeft - 1))
      }
      throw err
    })
  }
  return attempt(maxRetries)
}

/**
 * 直接调用大模型（同步执行，云函数内直接返回结果）
 * 使用带重试机制的云函数调用，避免 SDK 轮询超时导致请求未到达云函数
 * @param {string} taskType 任务类型：evaluate / format / cleanJobDesc / generateInterviewQA
 * @param {Object} params 任务参数
 * @returns {Promise<string>} LLM 返回的文本内容
 */
function callLlm(taskType, params) {
  const cfg = config.getConfig()
  if (!cfg.llmApiUrl) {
    return Promise.reject(new Error('LLM_NO_CONFIG'))
  }
  console.log('[callLlm] 准备调用云函数，任务类型:', taskType)
  return callCloudFunctionWithRetry('callLlm', {
    taskType,
    params,
    llmConfig: {
      llmApiUrl: cfg.llmApiUrl,
      llmModel: cfg.llmModel
    }
  }).then((result) => result.result)
}

/**
 * 清理 AI 返回内容中的 markdown 代码块、多余说明文字等
 * @param {string} content 原始内容
 * @returns {string} 清理后的内容
 */
function stripMarkdownCodeBlocks(content) {
  let text = content.trim()
  // 去除开头的 ```json / ```
  text = text.replace(/^```(?:json)?\s*\n?/i, '')
  // 去除结尾的 ``` 及之后的内容
  text = text.replace(/```[\s\S]*$/, '')
  return text.trim()
}

/**
 * 使用花括号平衡算法提取最外层 JSON 对象
 * @param {string} text 文本
 * @returns {string|null} 提取到的 JSON 字符串
 */
function extractBalancedJson(text) {
  let start = text.indexOf('{')
  if (start === -1) return null

  let depth = 0
  let inString = false
  let escape = false

  for (let i = start; i < text.length; i++) {
    const ch = text[i]

    if (inString) {
      if (escape) {
        escape = false
      } else if (ch === '\\') {
        escape = true
      } else if (ch === '"') {
        inString = false
      }
    } else {
      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        depth++
      } else if (ch === '}') {
        depth--
        if (depth === 0) {
          return text.substring(start, i + 1)
        }
      }
    }
  }

  return null
}

/**
 * 修复常见 JSON 格式问题（不保证全部成功）
 * @param {string} text JSON 字符串
 * @returns {string} 修复后的字符串
 */
function fixCommonJsonIssues(text) {
  return text
    // 去除对象/数组末尾多余的逗号
    .replace(/,(\s*[}\]])/g, '$1')
    // 把单引号包裹的字符串尝试转成双引号（简单场景）
    .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
}

/**
 * 从 AI 返回内容中提取并解析 JSON
 * 失败时返回包含诊断信息的错误
 * @param {string} content 原始内容
 * @returns {Object} 解析结果 { success: boolean, data?: Object, error?: string }
 */
function parseAiJson(content) {
  if (!content) {
    return { success: false, error: 'AI返回内容为空' }
  }

  const cleanContent = stripMarkdownCodeBlocks(content)

  // 策略1：直接解析
  try {
    return { success: true, data: JSON.parse(cleanContent) }
  } catch (e) {
    // continue
  }

  // 策略2：提取最外层平衡 JSON 对象
  const balanced = extractBalancedJson(cleanContent)
  if (balanced) {
    try {
      return { success: true, data: JSON.parse(balanced) }
    } catch (e) {
      // continue
    }

    // 策略3：对平衡 JSON 做常见格式修复后再解析
    try {
      const fixed = fixCommonJsonIssues(balanced)
      return { success: true, data: JSON.parse(fixed) }
    } catch (e) {
      // continue
    }
  }

  // 策略4：正则兜底提取
  const jsonMatch = cleanContent.match(/\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      return { success: true, data: JSON.parse(jsonMatch[0]) }
    } catch (e) {
      // continue
    }
  }

  // 全部失败，组装诊断信息
  let diagnostic = ''
  try {
    JSON.parse(cleanContent)
  } catch (e) {
    const posMatch = e.message.match(/position (\d+)/)
    if (posMatch) {
      const pos = parseInt(posMatch[1], 10)
      const start = Math.max(0, pos - 40)
      const end = Math.min(cleanContent.length, pos + 40)
      diagnostic = `，错误位置：${pos}，附近内容："${cleanContent.substring(start, end)}"`
    }
  }

  const preview = cleanContent.substring(0, 200).replace(/\s+/g, ' ')
  return {
    success: false,
    error: `无法从AI回复中提取有效JSON${diagnostic}，内容前缀：${preview}`
  }
}

/**
 * 调用大模型API评估面试
 * @param {string} transcript 面试转写文本
 * @param {string} position 面试岗位
 * @param {string} [jobDescText] 岗位需求文本（可选，用于结合岗位需求评估）
 * @returns {Promise<Object>} 评估结果
 */
function evaluateInterview(transcript, position, jobDescText) {
  return callLlm('evaluate', { transcript, position, jobDescText })
    .then((content) => {
      const parseResult = parseAiJson(content)
      if (!parseResult.success) {
        console.error('AI原始返回内容：', content)
        throw new Error(parseResult.error)
      }
      return parseResult.data
    })
    .catch((err) => {
      if (err.message === 'LLM_NO_CONFIG') throw err
      throw new Error('解析AI评估结果失败：' + err.message)
    })
}

/**
 * 使用大模型格式化录音转写文本
 * 将 ASR 返回的带说话人编号文本转换为"面试官：候选人："对话模式
 * @param {string} transcript 原始转写文本
 * @returns {Promise<string>} 格式化后的对话文本
 */
function formatTranscript(transcript) {
  const cfg = config.getConfig()
  // 未配置大模型 API 地址时直接返回原文本
  if (!cfg.llmApiUrl) {
    return Promise.resolve(transcript)
  }

  return callLlm('format', { transcript })
    .then((content) => {
      if (content && content.trim()) {
        return content.trim()
      }
      return transcript
    })
    .catch((err) => {
      console.error('格式化转写文本失败：', err)
      throw new Error('大模型格式化失败：' + err.message)
    })
}

/**
 * 调用腾讯云 OCR 通用印刷体识别
 * @param {string} imageBase64 图片的 Base64 字符串（支持纯 base64 或 data:image/...;base64,...）
 * @returns {Promise<Object>} { success, text, texts, rawResponse }
 */
function recogPrintedText(imageBase64) {
  return callCloudFunction('recogPrintedText', { imageBase64 })
}

/**
 * 使用大模型整理岗位需求文本
 * 去除 OCR 结果中的无关内容，只保留招聘需求
 * @param {string} ocrText OCR 识别出的原始文本
 * @returns {Promise<string>} 整理后的招聘需求文本
 */
function cleanJobDescText(ocrText) {
  return callLlm('cleanJobDesc', { text: ocrText })
    .then((content) => {
      if (content && content.trim()) {
        return content.trim()
      }
      return ocrText
    })
    .catch((err) => {
      if (err.message === 'LLM_NO_CONFIG') throw err
      console.error('整理岗位需求失败：', err)
      throw new Error('岗位需求整理失败：' + err.message)
    })
}

/**
 * 根据岗位需求与自身情况描述，生成面试问题与参考回答
 * @param {string} jobDescText 岗位需求文本
 * @param {string} selfDescText 自身情况描述（可选）
 * @param {string} position 面试岗位
 * @param {number} count 生成的问题数量（1-30）
 * @returns {Promise<Object>} { questions: [{ question, answer }] }
 */
function generateInterviewQA(jobDescText, selfDescText, position, count) {
  return callLlm('generateInterviewQA', { jobDescText, selfDescText, position, count })
    .then((content) => {
      const parseResult = parseAiJson(content)
      if (!parseResult.success) {
        console.error('AI原始返回内容：', content)
        throw new Error(parseResult.error)
      }
      return parseResult.data
    })
    .catch((err) => {
      if (err.message === 'LLM_NO_CONFIG') throw err
      throw new Error('生成面试问题失败：' + err.message)
    })
}

/**
 * 分析岗位匹配度
 * 根据招聘岗位需求与候选人自身情况描述，评估匹配程度
 * @param {string} jobDescText 岗位需求文本
 * @param {string} selfDescText 自身情况描述
 * @param {string} position 面试岗位
 * @returns {Promise<Object>} { matchScore, matchLevel, overallAnalysis, strengths, gaps, suggestions }
 */
function analyzeJobMatch(jobDescText, selfDescText, position) {
  return callLlm('analyzeJobMatch', { jobDescText, selfDescText, position })
    .then((content) => {
      const parseResult = parseAiJson(content)
      if (!parseResult.success) {
        console.error('AI原始返回内容：', content)
        throw new Error(parseResult.error)
      }
      return parseResult.data
    })
    .catch((err) => {
      if (err.message === 'LLM_NO_CONFIG') throw err
      throw new Error('岗位匹配度分析失败：' + err.message)
    })
}

module.exports = {
  evaluateInterview,
  formatTranscript,
  recogPrintedText,
  cleanJobDescText,
  generateInterviewQA,
  analyzeJobMatch
}
