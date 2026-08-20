/**
 * 用户积分系统前端调用服务
 * 封装对 pointsFunctions 云函数的调用
 */

const CLOUD_FUNCTION_NAME = 'pointsFunctions';

/**
 * 调用云函数通用方法
 * @param {string} type 云函数内部类型
 * @param {object} data 额外参数
 * @returns {Promise<object>}
 */
function callPointsFunction(type, data = {}) {
  return new Promise((resolve, reject) => {
    if (!wx.cloud) {
      reject(new Error('当前基础库不支持云能力，请升级微信版本'));
      return;
    }

    wx.cloud.callFunction({
      name: CLOUD_FUNCTION_NAME,
      data: { type, ...data },
      success(res) {
        const result = res.result || {};
        if (result.success) {
          resolve(result);
        } else {
          const err = new Error(result.errMsg || '积分操作失败');
          err.errCode = result.errCode || '';
          reject(err);
        }
      },
      fail(err) {
        reject(new Error('调用积分云函数失败：' + (err.errMsg || err.message)));
      }
    });
  });
}

/**
 * 获取当前用户积分
 * @returns {Promise<{success: boolean, data: object}>}
 */
function getUserPoints() {
  return callPointsFunction('getUserPoints');
}

/**
 * 奖励积分
 * @param {number} amount 奖励积分数量（正整数）
 * @param {string} source 积分来源，如 'complete_task'
 * @param {string} description 描述
 * @param {object} extraData 附加数据
 * @returns {Promise<{success: boolean, data: object}>}
 */
function rewardPoints(amount, source, description = '', extraData = {}) {
  return callPointsFunction('rewardPoints', {
    amount,
    source,
    description,
    extraData
  });
}

/**
 * 扣除积分
 * @param {number} amount 扣除积分数量（正整数）
 * @param {string} source 积分来源/用途
 * @param {string} description 描述
 * @param {object} extraData 附加数据
 * @returns {Promise<{success: boolean, data: object}>}
 */
function deductPoints(amount, source, description = '', extraData = {}) {
  return callPointsFunction('deductPoints', {
    amount,
    source,
    description,
    extraData
  });
}

module.exports = {
  getUserPoints,
  rewardPoints,
  deductPoints
};
