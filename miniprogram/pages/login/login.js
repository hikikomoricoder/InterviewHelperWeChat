const auth = require('../../services/auth')

Page({
  data: {
    isLoggingIn: false
  },

  onLoad() {
    // 已登录则直接进入首页
    if (auth.isLoggedIn()) {
      wx.reLaunch({ url: '/pages/index/index' })
    }
  },

  /**
   * 微信授权登录
   */
  handleLogin() {
    if (this.data.isLoggingIn) return

    this.setData({ isLoggingIn: true })
    auth.login().then((userInfo) => {
      if (userInfo.isNew) {
        wx.showToast({
          title: '新用户赠送60积分',
          icon: 'success',
          duration: 1500
        })
        setTimeout(() => {
          wx.reLaunch({ url: '/pages/index/index' })
        }, 1500)
      } else {
        wx.reLaunch({ url: '/pages/index/index' })
      }
    }).catch((err) => {
      wx.showToast({
        title: err.message || '登录失败',
        icon: 'none'
      })
    }).finally(() => {
      this.setData({ isLoggingIn: false })
    })
  }
})
