const config = require('../../config/config')
const auth = require('../../services/auth')

Page({
  data: {
    mode: 'api',
    apiConfig: {
      asrRegion: 'ap-guangzhou',
      asrEngineModelType: '16k_zh',
      asrSpeakerDiarization: true,
      asrSpeakerNumber: 2,
      llmApiUrl: '',
      llmModel: ''
    }
  },

  onLoad() {
    // 未登录跳转登录页
    if (!auth.isLoggedIn()) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const mode = config.getMode()
    const cfg = config.getConfig()
    this.setData({ mode: mode, apiConfig: cfg })
  },

  /**
   * 输入腾讯云 ASR 地域
   */
  onAsrRegionInput(e) {
    this.setData({ 'apiConfig.asrRegion': e.detail.value })
  },

  /**
   * 输入ASR引擎模型类型
   */
  onAsrEngineModelTypeInput(e) {
    this.setData({ 'apiConfig.asrEngineModelType': e.detail.value })
  },

  /**
   * 切换说话人分离
   */
  onAsrSpeakerDiarizationChange(e) {
    this.setData({ 'apiConfig.asrSpeakerDiarization': e.detail.value })
  },

  /**
   * 输入说话人数量
   */
  onAsrSpeakerNumberInput(e) {
    this.setData({ 'apiConfig.asrSpeakerNumber': parseInt(e.detail.value) || 2 })
  },

  /**
   * 输入LLM API地址
   */
  onLlmUrlInput(e) {
    this.setData({ 'apiConfig.llmApiUrl': e.detail.value })
  },

  /**
   * 输入LLM模型名称
   */
  onLlmModelInput(e) {
    this.setData({ 'apiConfig.llmModel': e.detail.value })
  },

  /**
   * 保存配置
   */
  saveConfig() {
    const { llmApiUrl } = this.data.apiConfig
    if (!llmApiUrl.trim()) {
      wx.showToast({ title: '请输入大模型API地址', icon: 'none' })
      return
    }

    config.saveConfig(this.data.apiConfig)
    wx.showToast({ title: '保存成功', icon: 'success' })
    setTimeout(() => {
      wx.navigateBack()
    }, 1000)
  },

  /**
   * 切换模式
   */
  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === this.data.mode) return
    this.setData({ mode: mode })
    config.saveMode(mode)
  },

  /**
   * 清除配置
   */
  clearConfig() {
    wx.showModal({
      title: '清除配置',
      content: '确定要清除所有API配置吗？',
      success: (res) => {
        if (res.confirm) {
          // 清除密钥，恢复默认地址和模型
          const cfg = {
            asrRegion: config.DEFAULT_CONFIG.asrRegion,
            asrEngineModelType: config.DEFAULT_CONFIG.asrEngineModelType,
            asrSpeakerDiarization: config.DEFAULT_CONFIG.asrSpeakerDiarization,
            asrSpeakerNumber: config.DEFAULT_CONFIG.asrSpeakerNumber,
            llmApiUrl: config.DEFAULT_CONFIG.llmApiUrl,
            llmModel: config.DEFAULT_CONFIG.llmModel
          }
          this.setData({ apiConfig: cfg })
          config.saveConfig(cfg)
          wx.showToast({ title: '已清除', icon: 'success' })
        }
      }
    })
  },

  preventTap() {}
})
