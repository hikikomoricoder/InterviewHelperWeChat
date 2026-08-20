const storage = require('../../services/storage')
const asr = require('../../services/asr')
const ai = require('../../services/ai')
const cloudStorage = require('../../services/cloud-storage')
const config = require('../../config/config')
const util = require('../../utils/util')
const auth = require('../../services/auth')
const points = require('../../services/points')

Page({
  data: {
    task: null,
    taskId: '',
    currentStep: 1, // 1:上传 2:转写执行 3:调整格式 4:AI评估 5:结果
    uploadProgress: 0,
    isUploading: false,
    isTranscribing: false,
    isEvaluating: false,
    showManualInput: false,
    manualText: '',
    manualTextLength: 0,
    transcriptEditable: false,
    editedTranscript: '',
    transcriptLength: 0,
    evaluation: null,
    expandedQaIndex: -1,
    typeText: '',
    audioDurationMinutes: 0,
    formatPoints: 0,
    evaluatePoints: 0,
    // 定向备面相关
    isPreprocessing: false,
    isGeneratingQA: false,
    isAnalyzingMatch: false,
    jobMatchResult: null,
    editedJobDescText: '',
    editedSelfDescText: '',
    prepQuestionCount: 5,
    prepQuestions: null,
    expandedPrepQaIndex: -1
  },

  onLoad(options) {
    // 未登录跳转登录页
    if (!auth.isLoggedIn()) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    if (options.id) {
      this.setData({ taskId: options.id })
      this.loadTask()
    }
  },

  onShow() {
    if (this.data.taskId) {
      this.loadTask()
    }
  },

  /**
   * 加载任务数据
   */
  loadTask() {
    const task = storage.getTask(this.data.taskId)
    if (!task) {
      wx.showToast({ title: '任务不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    // 定向备面任务：独立步骤逻辑
    if (task.type === 'preparation') {
      let step = 1
      if (task.status === 'created') step = 1
      else if (task.status === 'preprocessed') step = 2
      else if (task.status === 'completed') step = 3

      this.setData({
        task: task,
        currentStep: step,
        typeText: util.getTaskTypeText(task.type),
        prepQuestions: task.prepQuestions,
        editedJobDescText: task.jobDescText || '',
        editedSelfDescText: task.selfDescText || '',
        jobMatchResult: task.jobMatchResult || null,
        expandedPrepQaIndex: -1
      })

      // 若自身情况描述已填写，自动分析岗位匹配度
      if (step === 2) {
        this.analyzeJobMatchIfNeeded()
      }

      return
    }

    // 根据状态确定当前步骤
    let step = 1
    if (task.status === 'created') step = 1
    else if (task.status === 'uploaded' || task.status === 'transcribing') step = 2
    else if (task.status === 'transcribed') step = 3
    else if (task.status === 'evaluating') step = 4
    else if (task.status === 'completed') step = 5

    const transcript = task.transcript || ''
    this.setData({
      task: task,
      currentStep: step,
      evaluation: task.evaluation,
      editedTranscript: transcript,
      ...this.getTranscriptStats(transcript),
      typeText: util.getTaskTypeText(task.type)
    })

    // 获取录音时长（分钟），用于展示积分消耗说明
    if (task.audioPath) {
      this.getAudioDurationMinutes(task.audioPath).then(minutes => {
        this.setData({ audioDurationMinutes: minutes })
      })
    } else if (task.audioCloudFileID && !task.audioCloudUrl) {
      cloudStorage.getTempFileURL(task.audioCloudFileID).then(url => {
        storage.updateTask(this.data.taskId, { audioCloudUrl: url })
        return this.getAudioDurationMinutes(url)
      }).then(minutes => {
        this.setData({ audioDurationMinutes: minutes })
      })
    } else if (task.audioCloudUrl) {
      this.getAudioDurationMinutes(task.audioCloudUrl).then(minutes => {
        this.setData({ audioDurationMinutes: minutes })
      })
    }
  },

  /**
   * 清理任务关联的云存储录音
   * 删除成功后同步清空任务中的云文件引用
   */
  clearTaskCloudAudio() {
    const task = this.data.task
    if (!task || !task.audioCloudFileID) {
      return Promise.resolve()
    }
    return cloudStorage.deleteFile(task.audioCloudFileID).then(() => {
      const cleared = storage.updateTask(this.data.taskId, {
        audioCloudFileID: '',
        audioCloudUrl: ''
      })
      this.setData({ task: cleared })
    })
  },

  /**
   * 获取音频文件时长并转换为分钟（不足 1 分钟按 1 分钟计）
   * @param {string} filePath 音频文件路径或临时链接
   * @returns {Promise<number>} 分钟数，获取失败时返回 0
   */
  getAudioDurationMinutes(filePath) {
    return new Promise((resolve) => {
      if (!filePath) {
        resolve(0)
        return
      }

      const audioCtx = wx.createInnerAudioContext()
      audioCtx.src = filePath
      let resolved = false

      const finish = (duration) => {
        if (resolved) return
        resolved = true
        audioCtx.destroy()
        if (!duration || duration <= 0) {
          resolve(0)
          return
        }
        resolve(Math.max(1, Math.ceil(duration / 60)))
      }

      // 资源可播放后读取时长，预留 300ms 等待 duration 更新
      audioCtx.onCanplay(() => {
        setTimeout(() => finish(audioCtx.duration), 300)
      })

      audioCtx.onError((err) => {
        console.warn('获取音频时长失败', err)
        finish(0)
      })

      // 兜底超时
      setTimeout(() => finish(0), 3000)
    })
  },

  /**
   * 根据文字长度计算大模型格式化所需积分（每 3000 字 1 积分，不足按 1 积分计）
   */
  calcFormatPoints(length) {
    return Math.max(1, Math.ceil((length || 0) / 3000))
  },

  /**
   * 根据文字长度计算 AI 评估所需积分（每 3000 字 2 积分，不足按 1 单位计）
   */
  calcEvaluatePoints(length) {
    return Math.max(2, Math.ceil((length || 0) / 3000) * 2)
  },

  /**
   * 获取文字统计相关数据（字数、格式化积分、评估积分）
   */
  getTranscriptStats(transcript) {
    const length = transcript ? transcript.length : 0
    return {
      transcriptLength: length,
      formatPoints: this.calcFormatPoints(length),
      evaluatePoints: this.calcEvaluatePoints(length)
    }
  },

  /**
   * 选择音频文件并上传到云存储
   */
  chooseAudioFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['mp3', 'wav'],
      success: (res) => {
        const file = res.tempFiles[0]
        if (file.size > 100 * 1024 * 1024) {
          wx.showToast({ title: '文件不能超过100MB', icon: 'none' })
          return
        }

        this.setData({ isUploading: true, uploadProgress: 0 })

        cloudStorage.uploadAudio(file.path, (progress) => {
          this.setData({ uploadProgress: progress.progress })
        }).then(({ fileID }) => {
          const updated = storage.updateTask(this.data.taskId, {
            audioPath: file.path,
            audioCloudFileID: fileID,
            audioCloudUrl: '',
            audioName: file.name,
            audioSize: file.size,
            status: 'uploaded'
          })

          this.setData({
            task: updated,
            currentStep: 2,
            isUploading: false,
            uploadProgress: 0
          })

          // 获取录音时长（分钟），用于展示积分消耗说明
          this.getAudioDurationMinutes(file.path).then(minutes => {
            this.setData({ audioDurationMinutes: minutes })
          })

          wx.showToast({ title: '上传成功', icon: 'success' })
        }).catch(err => {
          this.setData({ isUploading: false, uploadProgress: 0 })
          wx.showModal({
            title: '上传失败',
            content: err.message,
            showCancel: false
          })
        })
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选择文件失败', icon: 'none' })
        }
      }
    })
  },

  /**
   * 开始语音转文字
   */
  startTranscription() {
    const task = this.data.task
    if (!task || (!task.audioCloudFileID && !task.audioPath)) {
      wx.showToast({ title: '请先上传录音文件', icon: 'none' })
      return
    }

    this.setData({ isTranscribing: true, uploadProgress: 0 })
    storage.updateTask(this.data.taskId, { status: 'transcribing' })

    // 优先使用云文件 ID，获取临时 URL 后请求 ASR
    const getAudioUrl = task.audioCloudFileID
      ? cloudStorage.getTempFileURL(task.audioCloudFileID).then(url => {
          // 同步保存 URL 到任务中，便于后续复用
          storage.updateTask(this.data.taskId, { audioCloudUrl: url })
          return url
        })
      : Promise.resolve(task.audioPath)

    // 先扣除积分，再执行转写调用
    const deductAmount = this.data.audioDurationMinutes > 0 ? this.data.audioDurationMinutes : 1
    points.deductPoints(deductAmount, 'transcription', '录音转写扣除积分', {
      taskType: task.type,
      taskId: this.data.taskId
    }).then(() => {
      // 积分扣除成功，执行转写
      return getAudioUrl.then(audioUrl => asr.transcribeAudio(audioUrl))
    }).then(text => {
      // 转写成功，刷新本地用户积分并进入调整格式步骤
      auth.refreshUserInfo()
      const updated = storage.updateTask(this.data.taskId, {
        transcript: text,
        status: 'transcribed'
      })
      this.setData({
        task: updated,
        isTranscribing: false,
        uploadProgress: 0,
        currentStep: 3,
        editedTranscript: text,
        ...this.getTranscriptStats(text)
      })
      wx.showToast({ title: '转写完成', icon: 'success' })
    }).catch(err => {
      console.error('[startTranscription] error', err)
      this.setData({ isTranscribing: false, uploadProgress: 0 })
      storage.updateTask(this.data.taskId, { status: 'uploaded' })

      if (err.errCode === 'POINTS_NOT_ENOUGH') {
        wx.showModal({
          title: '积分不足',
          content: '当前积分不足以完成转写，请前往获取积分后再试。',
          showCancel: false
        })
        return
      }

      if (err.message === 'ASR_NO_CONFIG') {
        // 未配置ASR API，提示手动输入
        this.setData({ showManualInput: true })
      } else {
        wx.showModal({
          title: '转写失败',
          content: err.message + '\n\n您也可以选择手动输入面试文字记录',
          showCancel: true,
          cancelText: '关闭',
          confirmText: '手动输入',
          success: (res) => {
            if (res.confirm) {
              this.setData({ showManualInput: true })
            }
          }
        })
      }
    })
  },

  /**
   * 手动输入文字 - 输入框
   */
  onManualTextInput(e) {
    this.setData({ 
      manualText: e.detail.value,
      manualTextLength: e.detail.value.length
    })
  },

  /**
   * 确认手动输入
   */
  confirmManualInput() {
    if (!this.data.manualText.trim()) {
      wx.showToast({ title: '请输入面试文字记录', icon: 'none' })
      return
    }

    const updated = storage.updateTask(this.data.taskId, {
      transcript: this.data.manualText,
      status: 'transcribed'
    })
    this.setData({
      task: updated,
      showManualInput: false,
      manualText: '',
      manualTextLength: 0,
      currentStep: 3,
      editedTranscript: this.data.manualText,
      ...this.getTranscriptStats(this.data.manualText)
    })
    wx.showToast({ title: '已保存', icon: 'success' })
  },

  /**
   * 打开手动输入弹窗
   */
  openManualInput() {
    this.setData({ 
      showManualInput: true,
      manualTextLength: this.data.manualText.length
    })
  },

  /**
   * 跳过录音上传，直接输入文本
   */
  skipToManualInput() {
    this.setData({ 
      showManualInput: true,
      manualTextLength: this.data.manualText.length
    })
  },

  /**
   * 关闭手动输入弹窗
   */
  closeManualInput() {
    this.setData({ showManualInput: false })
  },

  /**
   * 编辑转写文字
   */
  toggleEditTranscript() {
    if (this.data.transcriptEditable) {
      // 保存编辑
      const updated = storage.updateTask(this.data.taskId, {
        transcript: this.data.editedTranscript
      })
      this.setData({
        task: updated,
        transcriptEditable: false
      })
      wx.showToast({ title: '已保存', icon: 'success' })
    } else {
      this.setData({ transcriptEditable: true })
    }
  },

  /**
   * 转写文字编辑
   */
  onTranscriptEdit(e) {
    this.setData({ 
      editedTranscript: e.detail.value,
      ...this.getTranscriptStats(e.detail.value)
    })
  },

  /**
   * 开始AI评估
   */
  startEvaluation() {
    const transcript = this.data.editedTranscript || this.data.task.transcript
    if (!transcript || transcript.trim().length < 10) {
      wx.showToast({ title: '文字记录内容太少', icon: 'none' })
      return
    }

    // 检查配置
    if (!config.isConfigComplete()) {
      wx.showModal({
        title: '需要配置API',
        content: '请先在设置页面配置大模型API地址',
        showCancel: true,
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/settings/settings' })
          }
        }
      })
      return
    }

    this.setData({ isEvaluating: true })
    storage.updateTask(this.data.taskId, { status: 'evaluating' })

    // 先扣除积分，再执行 AI 评估
    const deductAmount = this.calcEvaluatePoints(transcript.length)
    points.deductPoints(deductAmount, 'evaluation', 'AI评估扣除积分', {
      taskType: this.data.task.type,
      taskId: this.data.taskId
    }).then(() => {
      return ai.evaluateInterview(transcript, this.data.task.position, this.data.task.jobDescText)
    }).then(result => {
      // 积分扣除并评估成功，刷新本地用户信息
      auth.refreshUserInfo()
      const updated = storage.updateTask(this.data.taskId, {
        evaluation: result,
        status: 'completed'
      })
      this.setData({
        task: updated,
        evaluation: result,
        isEvaluating: false,
        currentStep: 5
      })
      wx.showToast({ title: '评估完成', icon: 'success' })
    }).catch(err => {
      console.error('[startEvaluation] error', err)
      this.setData({ isEvaluating: false })
      storage.updateTask(this.data.taskId, { status: 'transcribed' })

      if (err.errCode === 'POINTS_NOT_ENOUGH') {
        wx.showModal({
          title: '积分不足',
          content: '当前积分不足以完成AI评估，请前往获取积分后再试。',
          showCancel: false
        })
        return
      }

      if (err.message === 'LLM_NO_CONFIG') {
        wx.showModal({
          title: '需要配置API',
          content: '请先在设置页面配置大模型API地址',
          showCancel: true,
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.navigateTo({ url: '/pages/settings/settings' })
            }
          }
        })
      } else {
        wx.showModal({
          title: '评估失败',
          content: err.message,
          showCancel: false
        })
      }
    })
  },

  /**
   * 重新评估
   */
  reEvaluate() {
    this.setData({ currentStep: 4 })
  },

  /**
   * 进入调整格式步骤（从转写执行页）
   */
  goToFormat() {
    this.setData({ currentStep: 3 })
  },

  /**
   * 使用大模型格式化转写文本
   */
  formatTranscript() {
    const transcript = this.data.editedTranscript || this.data.task.transcript
    if (!transcript || transcript.trim().length < 10) {
      wx.showToast({ title: '文字记录内容太少', icon: 'none' })
      return
    }

    // 检查配置
    if (!config.isConfigComplete()) {
      wx.showModal({
        title: '需要配置API',
        content: '请先在设置页面配置大模型API地址',
        showCancel: true,
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/settings/settings' })
          }
        }
      })
      return
    }

    this.setData({ isEvaluating: true })

    // 先扣除积分，再执行大模型格式化
    const deductAmount = this.calcFormatPoints(transcript.length)
    points.deductPoints(deductAmount, 'format', '大模型格式化扣除积分', {
      taskType: this.data.task.type,
      taskId: this.data.taskId
    }).then(() => {
      return ai.formatTranscript(transcript)
    }).then(formattedText => {
      // 积分扣除并格式化成功，刷新本地用户信息
      auth.refreshUserInfo()
      const updated = storage.updateTask(this.data.taskId, {
        transcript: formattedText,
        status: 'transcribed'
      })
      this.setData({
        task: updated,
        isEvaluating: false,
        editedTranscript: formattedText,
        ...this.getTranscriptStats(formattedText)
      })
      wx.showToast({ title: '格式化完成', icon: 'success' })
    }).catch(err => {
      console.error('[formatTranscript] error', err)
      this.setData({ isEvaluating: false })

      if (err.errCode === 'POINTS_NOT_ENOUGH') {
        wx.showModal({
          title: '积分不足',
          content: '当前积分不足以完成大模型格式化，请前往获取积分后再试。',
          showCancel: false
        })
        return
      }

      wx.showModal({
        title: '格式化失败',
        content: err.message,
        showCancel: false
      })
    })
  },

  /**
   * 进入AI评估（从调整格式页）
   */
  goToEvaluation() {
    // 从调整格式进入 AI 评估步骤，删除云端录音文件
    this.clearTaskCloudAudio()
    this.setData({ currentStep: 4 })
  },

  /**
   * 展开/收起问答分析
   */
  toggleQaExpand(e) {
    const index = e.currentTarget.dataset.index
    this.setData({
      expandedQaIndex: this.data.expandedQaIndex === index ? -1 : index
    })
  },

  /**
   * 格式化文件大小
   */
  formatFileSize(bytes) {
    if (bytes < 1024) return bytes + 'B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB'
    return (bytes / 1024 / 1024).toFixed(1) + 'MB'
  },

  // ====== 定向备面：信息预处理 ======

  /**
   * 读取图片为 Base64 字符串
   */
  readImageBase64(filePath) {
    return new Promise((resolve, reject) => {
      wx.getFileSystemManager().readFile({
        filePath,
        encoding: 'base64',
        success: (res) => resolve(res.data),
        fail: (err) => reject(new Error('读取图片失败：' + (err.errMsg || '')))
      })
    })
  },

  /**
   * 第一步：信息预处理 - OCR识别（先存本地）→ 大模型整理岗位需求（单独调用）
   * 拆分原因：LLM 云函数调用可能因执行时间过长导致客户端轮询超时(-404012)，
   *         先将 OCR 结果落盘，即使 LLM 超时也不丢失已识别的文本。
   */
  async startPreprocess() {
    const task = this.data.task
    if (!task || !task.jobDescImage) {
      wx.showToast({ title: '请先上传岗位需求截图', icon: 'none' })
      return
    }

    // 检查配置
    if (!config.isConfigComplete()) {
      wx.showModal({
        title: '需要配置API',
        content: '请先在设置页面配置大模型API地址',
        showCancel: true,
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/settings/settings' })
          }
        }
      })
      return
    }

    this.setData({ isPreprocessing: true })

    // ====== 阶段1：OCR 识别（快速，直接返回）→ 立即存本地 storage ======
    wx.showLoading({ title: '识别岗位需求...', mask: true })

    let ocrText = ''
    try {
      const imageBase64 = await this.readImageBase64(task.jobDescImage)
      const ocrRes = await ai.recogPrintedText(imageBase64)
      ocrText = ocrRes.text || ''

      if (!ocrText) {
        wx.hideLoading()
        wx.showToast({ title: 'OCR未识别到文本', icon: 'none' })
        this.setData({ isPreprocessing: false })
        return
      }
    } catch (ocrErr) {
      console.error('OCR识别失败', ocrErr)
      wx.hideLoading()
      this.setData({ isPreprocessing: false })
      wx.showModal({
        title: 'OCR识别失败',
        content: ocrErr.message || '请重试',
        showCancel: false
      })
      return
    }

    // OCR 成功 → 立即保存到本地 storage，确保数据不丢失
    const afterOcr = storage.updateTask(this.data.taskId, {
      jobDescText: ocrText,
      status: 'preprocessed'
    })
    this.setData({
      task: afterOcr,
      editedJobDescText: ocrText,
      editedSelfDescText: task.selfDescText || ''
    })

    // 延迟 500ms 再发起 LLM 调用，让微信 SDK 释放 OCR 云函数调用的轮询连接，
    // 避免连续调用同一云函数时 SDK 内部连接冲突导致请求未到达云函数
    await new Promise(resolve => setTimeout(resolve, 500))

    // ====== 阶段2：大模型整理岗位需求（单独调用，即使超时 OCR 结果已保存）======
    wx.showLoading({ title: '整理岗位需求...', mask: true })

    let jobDescText = ocrText
    try {
      jobDescText = await ai.cleanJobDescText(ocrText)
    } catch (llmErr) {
      // 大模型整理失败时，使用已保存的原始OCR文本
      console.warn('岗位需求整理失败，使用原始OCR文本：', llmErr)
      // 不向上抛异常，继续用 OCR 文本
    }

    wx.hideLoading()

    // 用 LLM 整理结果（或 OCR 原文）更新 storage
    const finalUpdated = storage.updateTask(this.data.taskId, {
      jobDescText: jobDescText
    })

    this.setData({
      task: finalUpdated,
      isPreprocessing: false,
      currentStep: 2,
      editedJobDescText: jobDescText
    })

    // 若自身情况描述已填写，自动分析岗位匹配度
    this.analyzeJobMatchIfNeeded()

    wx.showToast({ title: '预处理完成', icon: 'success' })
  },

  /**
   * 跳过预处理（已有jobDescText时直接进入第二步）
   */
  skipPreprocess() {
    const task = this.data.task
    const updated = storage.updateTask(this.data.taskId, {
      status: 'preprocessed'
    })
    this.setData({
      task: updated,
      currentStep: 2,
      editedJobDescText: task.jobDescText || '',
      editedSelfDescText: task.selfDescText || ''
    })

    // 若自身情况描述已填写，自动分析岗位匹配度
    this.analyzeJobMatchIfNeeded()
  },

  // ====== 定向备面：生成问题 ======

  /**
   * 编辑岗位需求文本
   */
  onPrepJobDescEdit(e) {
    this.setData({ editedJobDescText: e.detail.value })
  },

  /**
   * 编辑自身情况描述
   */
  onPrepSelfDescEdit(e) {
    this.setData({ editedSelfDescText: e.detail.value })
  },

  /**
   * 输入问题数量
   */
  onPrepCountInput(e) {
    let count = parseInt(e.detail.value) || 1
    if (count > 30) count = 30
    if (count < 1) count = 1
    this.setData({ prepQuestionCount: count })
  },

  /**
   * 保存编辑并生成面试问题
   */
  async startGenerateQA() {
    const jobDescText = this.data.editedJobDescText
    if (!jobDescText || !jobDescText.trim()) {
      wx.showToast({ title: '岗位需求信息为空', icon: 'none' })
      return
    }

    // 检查配置
    if (!config.isConfigComplete()) {
      wx.showModal({
        title: '需要配置API',
        content: '请先在设置页面配置大模型API地址',
        showCancel: true,
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/settings/settings' })
          }
        }
      })
      return
    }

    // 先保存编辑的文本
    const updated = storage.updateTask(this.data.taskId, {
      jobDescText: jobDescText,
      selfDescText: this.data.editedSelfDescText
    })
    this.setData({ task: updated, isGeneratingQA: true })

    const count = this.data.prepQuestionCount

    // 扣除积分：每5个问题1积分
    const deductAmount = Math.max(1, Math.ceil(count / 5))
    points.deductPoints(deductAmount, 'generateQA', '生成面试问题扣除积分', {
      taskType: 'preparation',
      taskId: this.data.taskId
    }).then(() => {
      return ai.generateInterviewQA(jobDescText, this.data.editedSelfDescText, this.data.task.position, count)
    }).then(result => {
      auth.refreshUserInfo()
      const questions = (result && result.questions) || []
      const updateData = {
        prepQuestions: questions,
        status: 'completed'
      }
      // 若已有匹配度分析结果，一并持久化
      if (this.data.jobMatchResult) {
        updateData.jobMatchResult = this.data.jobMatchResult
      }
      const updatedTask = storage.updateTask(this.data.taskId, updateData)
      this.setData({
        task: updatedTask,
        prepQuestions: questions,
        isGeneratingQA: false,
        currentStep: 3,
        expandedPrepQaIndex: -1
      })
      wx.showToast({ title: '生成完成', icon: 'success' })
    }).catch(err => {
      console.error('[startGenerateQA] error', err)
      this.setData({ isGeneratingQA: false })

      if (err.errCode === 'POINTS_NOT_ENOUGH') {
        wx.showModal({
          title: '积分不足',
          content: '当前积分不足以生成面试问题，请前往获取积分后再试。',
          showCancel: false
        })
        return
      }

      if (err.message === 'LLM_NO_CONFIG') {
        wx.showModal({
          title: '需要配置API',
          content: '请先在设置页面配置大模型API地址',
          showCancel: true,
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.navigateTo({ url: '/pages/settings/settings' })
            }
          }
        })
      } else {
        wx.showModal({
          title: '生成失败',
          content: err.message,
          showCancel: false
        })
      }
    })
  },

  // ====== 定向备面：结果展示 ======

  /**
   * 展开/收起面试问题详情
   */
  togglePrepQaExpand(e) {
    const index = e.currentTarget.dataset.index
    this.setData({
      expandedPrepQaIndex: this.data.expandedPrepQaIndex === index ? -1 : index
    })
  },

  /**
   * 返回第二步重新生成
   */
  regenerateQA() {
    this.setData({
      currentStep: 2,
      expandedPrepQaIndex: -1,
      jobMatchResult: null
    })
    this.analyzeJobMatchIfNeeded()
  },

  /**
   * 分析岗位匹配度（若有自身情况描述）
   * 在进入步骤2时自动触发
   */
  analyzeJobMatchIfNeeded() {
    const selfDescText = this.data.editedSelfDescText
    const jobDescText = this.data.editedJobDescText

    // 仅当自身情况描述和岗位需求都存在时才分析
    if (!selfDescText || !selfDescText.trim() || !jobDescText || !jobDescText.trim()) {
      return
    }

    // 已有匹配结果则不再重复分析
    if (this.data.jobMatchResult) {
      return
    }

    this.setData({ isAnalyzingMatch: true, jobMatchResult: null })

    // 延迟 500ms 让微信 SDK 释放上一个云函数调用的轮询连接
    setTimeout(() => {
      ai.analyzeJobMatch(jobDescText, selfDescText, this.data.task.position)
        .then((result) => {
          // 持久化到本地存储
          storage.updateTask(this.data.taskId, { jobMatchResult: result })
          this.setData({
            isAnalyzingMatch: false,
            jobMatchResult: result
          })
        })
        .catch((err) => {
          console.error('[analyzeJobMatch] 分析失败', err)
          this.setData({ isAnalyzingMatch: false })
          // 分析失败不阻塞主流程，静默处理
        })
    }, 500)
  },

  /**
   * 阻止穿透
   */
  preventTap() {}
})
