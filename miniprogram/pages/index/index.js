const storage = require('../../services/storage')
const util = require('../../utils/util')
const auth = require('../../services/auth')
const ai = require('../../services/ai')

Page({
  data: {
    tasks: [],
    totalCount: 0,
    activeCount: 0,
    completedCount: 0,
    showCreateTypeModal: false,
    showCreateModal: false,
    showDevToast: false,
    createType: '',
    newTask: {
      name: '',
      position: '',
      company: '',
      jobDescImage: '',
      selfDescText: '',
      resumeImage: ''
    },
    // 拖拽删除相关
    draggingId: '',
    dragOffsetY: 0,
    isDragging: false,
    trashActive: false,
    trashTopY: 0,
    userInfo: null,
    currentPoints: 0
  },

  onLoad() {
    // 计算垃圾桶触发区域的位置
    const sys = wx.getSystemInfoSync()
    const scale = sys.windowWidth / 750
    // 垃圾桶区域：屏幕底部 250rpx 范围内
    this.setData({
      trashTopY: sys.windowHeight - 250 * scale
    })
    this.loadUserInfo()
    this.refreshUserInfo()
  },

  onShow() {
    // 未登录则跳回登录页
    if (!auth.isLoggedIn()) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    this.loadTasks()
    this.loadUserInfo()
  },

  /**
   * 加载本地缓存的用户信息
   */
  loadUserInfo() {
    const userInfo = auth.getUserInfo()
    this.setData({
      userInfo,
      currentPoints: userInfo ? (userInfo.currentPoints || 0) : 0
    })
    const app = getApp()
    if (app && app.globalData) {
      app.globalData.userInfo = userInfo
    }
  },

  /**
   * 从云端刷新用户信息（积分等）
   */
  refreshUserInfo() {
    auth.refreshUserInfo().then((userInfo) => {
      this.setData({
        userInfo,
        currentPoints: userInfo.currentPoints || 0
      })
      const app = getApp()
      if (app && app.globalData) {
        app.globalData.userInfo = userInfo
      }
    }).catch((err) => {
      console.error('刷新用户信息失败', err)
    })
  },

  /**
   * 退出登录
   */
  logout() {
    wx.showModal({
      title: '退出登录',
      content: '确定要退出当前账号吗？',
      success: (res) => {
        if (res.confirm) {
          auth.logout()
          wx.reLaunch({ url: '/pages/login/login' })
        }
      }
    })
  },

  /**
   * 加载任务列表
   */
  loadTasks() {
    const tasks = storage.getTasks()
    const formattedTasks = tasks.map(t => ({
      ...t,
      statusText: util.getStatusText(t.status, t.type),
      typeText: util.getTaskTypeText(t.type),
      timeText: util.formatRelativeTime(t.createdAt)
    }))
    const completedCount = tasks.filter(t => t.status === 'completed').length
    this.setData({
      tasks: formattedTasks,
      totalCount: tasks.length,
      activeCount: tasks.length - completedCount,
      completedCount: completedCount
    })
  },

  /**
   * 打开创建类型选择弹窗
   */
  openCreateTypeModal() {
    this.setData({ showCreateTypeModal: true })
  },

  closeCreateTypeModal() {
    this.setData({ showCreateTypeModal: false })
  },

  /**
   * 选择创建类型
   */
  selectCreateType(e) {
    const type = e.currentTarget.dataset.type
    if (type === 'mock') {
      // 模拟面试开发测试中
      this.setData({
        showCreateTypeModal: false,
        showDevToast: true
      })
      setTimeout(() => {
        this.setData({ showDevToast: false })
      }, 2000)
      return
    }
    this.setData({
      showCreateTypeModal: false,
      createType: type,
      showCreateModal: true,
      newTask: { name: '', position: '', company: '', jobDescImage: '', selfDescText: '', resumeImage: '' }
    })
  },

  /**
   * 打开创建任务表单弹窗
   */
  openCreateModal() {
    this.setData({
      showCreateModal: true,
      newTask: { name: '', position: '', company: '', jobDescImage: '', selfDescText: '', resumeImage: '' }
    })
  },

  closeCreateModal() {
    this.setData({
      showCreateModal: false,
      createType: ''
    })
  },

  onNameInput(e) {
    this.setData({ 'newTask.name': e.detail.value })
  },

  onPositionInput(e) {
    this.setData({ 'newTask.position': e.detail.value })
  },

  onCompanyInput(e) {
    this.setData({ 'newTask.company': e.detail.value })
  },

  /**
   * 选择岗位需求图片
   */
  chooseJobDescImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempFilePath = res.tempFiles[0].tempFilePath
        this.setData({ 'newTask.jobDescImage': tempFilePath })
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选择图片失败', icon: 'none' })
        }
      }
    })
  },

  /**
   * 移除岗位需求图片
   */
  removeJobDescImage() {
    this.setData({ 'newTask.jobDescImage': '' })
  },

  /**
   * 输入自身情况描述
   */
  onSelfDescInput(e) {
    this.setData({ 'newTask.selfDescText': e.detail.value })
  },

  /**
   * 选择自身简历截图
   */
  chooseResumeImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempFilePath = res.tempFiles[0].tempFilePath
        this.setData({ 'newTask.resumeImage': tempFilePath })
      },
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          wx.showToast({ title: '选择图片失败', icon: 'none' })
        }
      }
    })
  },

  /**
   * 移除自身简历截图
   */
  removeResumeImage() {
    this.setData({ 'newTask.resumeImage': '' })
  },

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
   * 实际写入本地任务
   */
  doCreateTask(type, jobDescText = '') {
    storage.createTask({
      ...this.data.newTask,
      type,
      jobDescText
    })
    this.setData({ showCreateModal: false, createType: '' })
    this.loadTasks()
    wx.showToast({ title: '创建成功', icon: 'success' })
  },

  async confirmCreate() {
    const { name, position, jobDescImage } = this.data.newTask
    const type = this.data.createType || 'evaluation'

    if (!name.trim()) {
      wx.showToast({ title: '请输入任务名称', icon: 'none' })
      return
    }
    if (!position.trim()) {
      wx.showToast({ title: '请输入面试岗位', icon: 'none' })
      return
    }

    // 面试评价任务上传了岗位需求图片时：OCR 识别 -> 大模型整理 -> 保存到本地
    if (type === 'evaluation' && jobDescImage) {
      let jobDescText = ''
      try {
        wx.showLoading({ title: '识别岗位需求...', mask: true })
        const imageBase64 = await this.readImageBase64(jobDescImage)
        const ocrRes = await ai.recogPrintedText(imageBase64)
        const ocrText = ocrRes.text || ''

        if (!ocrText) {
          wx.hideLoading()
          wx.showToast({ title: 'OCR未识别到文本', icon: 'none' })
        } else {
          wx.showLoading({ title: '整理招聘需求...', mask: true })
          try {
            jobDescText = await ai.cleanJobDescText(ocrText)
          } catch (err) {
            // 大模型未配置或整理失败时，回退保存原始 OCR 文本
            jobDescText = ocrText
            console.warn('岗位需求整理失败，使用原始OCR文本：', err)
          }
        }
      } catch (err) {
        console.error('岗位需求识别失败', err)
        wx.hideLoading()
        wx.showModal({
          title: '岗位需求识别失败',
          content: err.message + '\n是否仍要创建任务？',
          showCancel: true,
          confirmText: '继续创建',
          success: (res) => {
            if (res.confirm) {
              this.doCreateTask(type, '')
            }
          }
        })
        return
      } finally {
        wx.hideLoading()
      }

      this.doCreateTask(type, jobDescText)
      return
    }

    this.doCreateTask(type, '')
  },

  // ====== 拖拽删除 ======

  /**
   * 触摸开始
   */
  onDragStart(e) {
    if (this.data.showCreateModal || this.data.showCreateTypeModal) return
    this._dragStartY = e.touches[0].clientY
    this.setData({
      draggingId: e.currentTarget.dataset.id,
      isDragging: false,
      trashActive: false,
      dragOffsetY: 0
    })
  },

  /**
   * 触摸移动
   */
  onDragMove(e) {
    if (!this.data.draggingId) return

    const currentY = e.touches[0].clientY
    const deltaY = currentY - this._dragStartY

    // 仅允许向下拖拽
    const offsetY = Math.max(0, deltaY)

    // 超过阈值进入拖拽模式
    if (!this.data.isDragging && offsetY > 10) {
      this.setData({ isDragging: true })
    }

    if (this.data.isDragging) {
      // 限制最大拖拽距离
      const clampedOffset = Math.min(offsetY, 400)
      const trashActive = currentY > this.data.trashTopY
      this.setData({
        dragOffsetY: clampedOffset,
        trashActive: trashActive
      })
    }
  },

  /**
   * 触摸结束
   */
  onDragEnd() {
    if (!this.data.draggingId) return

    const taskId = this.data.draggingId
    const wasDragging = this.data.isDragging

    if (wasDragging && this.data.trashActive) {
      // 拖到垃圾桶 - 执行删除
      storage.deleteTask(taskId)

      this.setData({
        draggingId: '',
        dragOffsetY: 0,
        isDragging: false,
        trashActive: false
      })

      this.loadTasks()
      wx.showToast({ title: '已删除', icon: 'success' })
    } else {
      // 回弹
      this.setData({
        draggingId: '',
        dragOffsetY: 0,
        isDragging: false,
        trashActive: false
      })

      // 未拖拽 - 视为点击，跳转详情
      if (!wasDragging) {
        wx.navigateTo({
          url: '/pages/detail/detail?id=' + taskId
        })
      }
    }
  },

  /**
   * 跳转设置页
   */
  goToSettings() {
    wx.navigateTo({
      url: '/pages/settings/settings'
    })
  },

  preventTap() {}
})
