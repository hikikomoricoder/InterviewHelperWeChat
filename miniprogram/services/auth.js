/**
 * 用户认证服务
 * 管理微信授权登录、登录态、用户信息
 */

const USER_INFO_KEY = 'user_info'

/**
 * 获取本地缓存的用户信息
 */
function getUserInfo() {
  return wx.getStorageSync(USER_INFO_KEY) || null
}

/**
 * 判断是否已登录
 */
function isLoggedIn() {
  const user = getUserInfo()
  return !!(user && user.openid)
}

/**
 * 保存用户信息
 */
function setUserInfo(userInfo) {
  wx.setStorageSync(USER_INFO_KEY, userInfo)
}

/**
 * 调用云函数获取当前用户 openid
 */
function fetchOpenId() {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'quickstartFunctions',
      data: { type: 'getOpenId' },
      success: (res) => {
        const result = res.result || {}
        if (result.openid) {
          resolve(result.openid)
        } else {
          reject(new Error(result.errMsg || '获取用户标识失败'))
        }
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '微信登录失败'))
      }
    })
  })
}

/**
 * 检查并领取每周首登积分奖励
 * 不阻塞主流程，失败时静默忽略
 * @returns {Promise<Object|null>}
 */
function checkWeeklyBonus() {
  return new Promise((resolve) => {
    wx.cloud.callFunction({
      name: 'userFunctions',
      data: { type: 'checkWeeklyBonus' },
      success: (res) => {
        const result = res.result || {}
        if (result.success && result.data) {
          resolve(result.data)
        } else {
          resolve(null)
        }
      },
      fail: () => {
        resolve(null)
      }
    })
  })
}

/**
 * 调用云函数注册/初始化 users 记录
 * 首次登录赠送 60 积分
 */
function registerCloudUser(userInfo) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'userFunctions',
      data: {
        type: 'registerUser',
        userInfo: {
          nickName: userInfo.nickName,
          avatarUrl: userInfo.avatarUrl
        }
      },
      success: (res) => {
        const result = res.result || {}
        if (result.success && result.data) {
          resolve(result.data)
        } else {
          reject(new Error(result.errMsg || '用户注册失败'))
        }
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '调用用户注册云函数失败'))
      }
    })
  })
}

/**
 * 通过微信授权获取用户信息并登录
 * @returns {Promise<Object>} 登录后的用户信息
 */
function login() {
  return new Promise((resolve, reject) => {
    wx.getUserProfile({
      desc: '用于完善用户资料',
      lang: 'zh_CN',
      success: (profileRes) => {
        const userProfile = profileRes.userInfo || {}
        fetchOpenId().then((openid) => {
          let userInfo = {
            openid,
            nickName: userProfile.nickName || '微信用户',
            avatarUrl: userProfile.avatarUrl || '',
            gender: userProfile.gender || 0,
            country: userProfile.country || '',
            province: userProfile.province || '',
            city: userProfile.city || '',
            currentPoints: 0,
            totalPoints: 0,
            loginAt: Date.now()
          }
          // 同步到云端 users 集合，获取初始积分
          return registerCloudUser(userInfo).then((cloudUser) => {
            userInfo = {
              ...userInfo,
              currentPoints: cloudUser.currentPoints || 0,
              totalPoints: cloudUser.totalPoints || 0,
              _id: cloudUser._id,
              isNew: !!cloudUser.isNew
            }
            setUserInfo(userInfo)
            // 检查每周首登奖励（不阻塞登录流程）
            return checkWeeklyBonus().then((bonusData) => {
              if (bonusData && bonusData.granted) {
                userInfo.currentPoints = (userInfo.currentPoints || 0) + bonusData.amount
                userInfo.totalPoints = (userInfo.totalPoints || 0) + bonusData.amount
                setUserInfo(userInfo)
              }
              resolve(userInfo)
            }).catch(() => {
              resolve(userInfo)
            })
          })
        }).catch(reject)
      },
      fail: (err) => {
        if (err.errMsg && err.errMsg.indexOf('cancel') !== -1) {
          reject(new Error('您取消了授权'))
        } else {
          reject(new Error(err.errMsg || '授权失败'))
        }
      }
    })
  })
}

/**
 * 从云端刷新当前用户信息（积分等）
 */
function refreshUserInfo() {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'userFunctions',
      data: { type: 'getUser' },
      success: (res) => {
        const result = res.result || {}
        if (result.success && result.data) {
          const cloudUser = result.data
          const localUser = getUserInfo() || {}
          let userInfo = {
            ...localUser,
            currentPoints: cloudUser.currentPoints || 0,
            totalPoints: cloudUser.totalPoints || 0,
            _id: cloudUser._id,
            nickName: cloudUser.nickName || localUser.nickName,
            avatarUrl: cloudUser.avatarUrl || localUser.avatarUrl
          }
          setUserInfo(userInfo)
          // 检查每周首登奖励（不阻塞刷新流程）
          checkWeeklyBonus().then((bonusData) => {
            if (bonusData && bonusData.granted) {
              userInfo.currentPoints = (userInfo.currentPoints || 0) + bonusData.amount
              userInfo.totalPoints = (userInfo.totalPoints || 0) + bonusData.amount
              setUserInfo(userInfo)
            }
          }).catch(() => {})
          resolve(userInfo)
        } else if (result.errCode === 'USER_NOT_FOUND') {
          // 旧用户未在 users 集合注册，执行补注册并赠送初始积分
          const localUser = getUserInfo() || {}
          registerCloudUser(localUser).then((cloudUser) => {
            const userInfo = {
              ...localUser,
              currentPoints: cloudUser.currentPoints || 0,
              totalPoints: cloudUser.totalPoints || 0,
              _id: cloudUser._id,
              isNew: true
            }
            setUserInfo(userInfo)
            // 检查每周首登奖励（不阻塞刷新流程）
            checkWeeklyBonus().then((bonusData) => {
              if (bonusData && bonusData.granted) {
                userInfo.currentPoints = (userInfo.currentPoints || 0) + bonusData.amount
                userInfo.totalPoints = (userInfo.totalPoints || 0) + bonusData.amount
                setUserInfo(userInfo)
              }
            }).catch(() => {})
            resolve(userInfo)
          }).catch(reject)
        } else {
          reject(new Error(result.errMsg || '刷新用户信息失败'))
        }
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '调用查询用户云函数失败'))
      }
    })
  })
}

/**
 * 退出登录
 */
function logout() {
  try {
    wx.removeStorageSync(USER_INFO_KEY)
  } catch (e) {
    console.error('清除登录态失败', e)
  }
}

/**
 * 检查登录态，未登录则跳转到登录页
 */
function requireLogin() {
  if (!isLoggedIn()) {
    wx.reLaunch({ url: '/pages/login/login' })
    return false
  }
  return true
}

module.exports = {
  getUserInfo,
  isLoggedIn,
  setUserInfo,
  login,
  logout,
  requireLogin,
  fetchOpenId,
  registerCloudUser,
  refreshUserInfo,
  checkWeeklyBonus
}
