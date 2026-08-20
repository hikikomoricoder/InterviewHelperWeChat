// app.js
const auth = require('./services/auth')

App({
  onLaunch() {
    // 初始化云开发
    this.globalData = {
      // env 参数说明：
      // env 参数决定接下来小程序发起的云开发调用（wx.cloud.xxx）会请求到哪个云环境的资源
      // 此处请填入环境 ID, 环境 ID 可在微信开发者工具右上顶部工具栏点击云开发按钮打开获取
      env: "your-cloud-env-id",
      // 任务状态枚举
      TASK_STATUS: {
        CREATED: 'created',         // 已创建，待上传
        UPLOADED: 'uploaded',       // 已上传录音
        TRANSCRIBING: 'transcribing', // 转写中
        TRANSCRIBED: 'transcribed', // 已转写
        EVALUATING: 'evaluating',   // 评估中
        COMPLETED: 'completed'      // 已完成
      }
    }

    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }

    // 初始化默认API配置
    const config = require('./config/config')
    const apiConfig = wx.getStorageSync('apiConfig')
    if (!apiConfig) {
      wx.setStorageSync('apiConfig', config.DEFAULT_CONFIG)
    }

    // 加载用户登录态到全局
    const userInfo = auth.getUserInfo()
    if (userInfo) {
      this.globalData.userInfo = userInfo
    }
  },

  globalData: {
    env: "your-cloud-env-id",
    userInfo: null,
    TASK_STATUS: {
      CREATED: 'created',
      UPLOADED: 'uploaded',
      TRANSCRIBING: 'transcribing',
      TRANSCRIBED: 'transcribed',
      EVALUATING: 'evaluating',
      COMPLETED: 'completed'
    }
  }
})
