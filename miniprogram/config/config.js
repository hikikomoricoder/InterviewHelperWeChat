/**
 * 全局配置文件
 * 用于管理API地址、密钥等配置
 * 用户可在设置页面中修改这些配置
 */

// 默认API配置
const DEFAULT_CONFIG = {
  // 语音转文字 API 配置（腾讯云 ASR，通过云函数调用）
  // 腾讯云密钥已迁移到云函数环境变量（tencent_cloud_id / tencent_cloud_key），前端不再保存
  asrRegion: 'ap-guangzhou',          // 腾讯云 ASR 地域，如 ap-guangzhou、ap-beijing
  asrEngineModelType: '16k_zh',       // 腾讯云ASR引擎模型类型
  asrSpeakerDiarization: true,        // 是否开启说话人分离
  asrSpeakerNumber: 2,                // 说话人数量

  // 大模型 API 配置 (DeepSeek，OpenAI兼容格式)
  // LLM API 密钥已迁移到云函数环境变量（llm_api_key），前端不再保存
  llmApiUrl: 'https://api.deepseek.com/v1/chat/completions',
  llmModel: 'deepseek-v4-flash'       // 使用的模型
}

/**
 * 获取API配置（从本地存储中读取，不存在则用默认值）
 */
function getConfig() {
  const config = wx.getStorageSync('apiConfig')
  const merged = { ...DEFAULT_CONFIG, ...config }
  // LLM API Key 已迁移到云函数环境变量，不再保留在前端
  delete merged.llmApiKey
  return merged
}

/**
 * 保存API配置到本地存储
 */
function saveConfig(config) {
  const data = { ...DEFAULT_CONFIG, ...config }
  // LLM API Key 已迁移到云函数环境变量，不再保留在前端
  delete data.llmApiKey
  wx.setStorageSync('apiConfig', data)
}

/**
 * 检查API配置是否完整
 */
function isConfigComplete() {
  // 用户模式下无需配置API
  if (getMode() === 'user') return true
  const config = getConfig()
  // LLM API Key 已迁移到云函数环境变量，前端只需检查 API 地址
  return !!(config.llmApiUrl)
}

const MODE_KEY = 'app_mode'

/**
 * 获取当前模式：'api' 或 'user'
 */
function getMode() {
  return wx.getStorageSync(MODE_KEY) || 'api'
}

/**
 * 保存模式
 */
function saveMode(mode) {
  wx.setStorageSync(MODE_KEY, mode)
}

module.exports = {
  DEFAULT_CONFIG,
  getConfig,
  saveConfig,
  isConfigComplete,
  getMode,
  saveMode
}
