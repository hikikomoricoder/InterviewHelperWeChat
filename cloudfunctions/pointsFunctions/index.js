const cloud = require('wx-server-sdk');
cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;

const USERS_COLLECTION = 'users';
const POINTS_LOG_COLLECTION = 'points_logs';

// 积分变动类型
const POINTS_CHANGE_TYPE = {
  REWARD: 'reward',   // 奖励积分
  DEDUCT: 'deduct',   // 扣除积分
  INIT: 'init'        // 初始化
};

// 积分来源枚举（业务方可按需扩展）
const POINTS_SOURCE = {
  REGISTER: 'register',           // 注册奖励
  DAILY_SIGN: 'daily_sign',       // 每日签到
  COMPLETE_TASK: 'complete_task', // 完成任务
  EVALUATION: 'evaluation',       // 面试评估
  EXCHANGE: 'exchange',           // 积分兑换
  ADMIN_ADJUST: 'admin_adjust',   // 管理员调整
  OTHER: 'other'
};

// 获取当前调用用户的 openid
function getCurrentOpenId() {
  const wxContext = cloud.getWXContext();
  return wxContext.OPENID;
}

// 校验积分数值
function validateAmount(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return { valid: false, errMsg: '积分数量必须是数字' };
  }
  if (!Number.isInteger(amount)) {
    return { valid: false, errMsg: '积分数量必须是整数' };
  }
  if (amount <= 0) {
    return { valid: false, errMsg: '积分数量必须大于 0' };
  }
  return { valid: true };
}

// 校验来源与描述
function validateSource(source, description) {
  if (!source) {
    return { valid: false, errMsg: '缺少积分来源 source' };
  }
  if (typeof source !== 'string') {
    return { valid: false, errMsg: '积分来源必须是字符串' };
  }
  if (description && typeof description !== 'string') {
    return { valid: false, errMsg: '积分描述必须是字符串' };
  }
  return { valid: true };
}

// 确保 users 集合存在
async function ensureUsersCollection() {
  try {
    await db.createCollection(USERS_COLLECTION);
  } catch (e) {
    // 集合已存在，忽略
  }
}

// 查询 users 集合中的用户
async function getUser(openId) {
  await ensureUsersCollection();
  const res = await db.collection(USERS_COLLECTION).where({ openid: openId }).get();
  if (res.data && res.data.length > 0) {
    return res.data[0];
  }
  return null;
}

// 确保 points_logs 集合存在
async function ensurePointsLogCollection() {
  try {
    await db.createCollection(POINTS_LOG_COLLECTION);
  } catch (e) {
    // 集合已存在，忽略
  }
}

// 写入积分变动日志（points_logs）
async function addPointsLog({ openId, type, amount, taskType, taskId, description }) {
  await ensurePointsLogCollection();
  return await db.collection(POINTS_LOG_COLLECTION).add({
    data: {
      openId,
      type,
      amount: Math.abs(amount),
      taskType: taskType || '',
      taskId: taskId || '',
      description: description || '',
      createdAt: db.serverDate()
    }
  });
}

// 查询用户当前积分
const getUserPoints = async () => {
  try {
    const openId = getCurrentOpenId();
    if (!openId) {
      return { success: false, errMsg: '未获取到用户 openId' };
    }

    const user = await getUser(openId);
    if (!user) {
      return { success: false, errMsg: '用户不存在' };
    }

    return {
      success: true,
      data: {
        openId,
        totalPoints: user.currentPoints || 0,
        totalRewarded: user.totalPoints || 0,
        totalDeducted: (user.totalPoints || 0) - (user.currentPoints || 0),
        updatedAt: user.updatedAt
      }
    };
  } catch (e) {
    console.error('getUserPoints error', e);
    return { success: false, errMsg: e.message || '查询积分失败' };
  }
};

// 奖励积分
const rewardPoints = async (event) => {
  try {
    const { amount, source, description, extraData } = event;
    const openId = getCurrentOpenId();
    if (!openId) {
      return { success: false, errMsg: '未获取到用户 openId' };
    }

    const amountCheck = validateAmount(amount);
    if (!amountCheck.valid) {
      return { success: false, errMsg: amountCheck.errMsg };
    }

    const sourceCheck = validateSource(source, description);
    if (!sourceCheck.valid) {
      return { success: false, errMsg: sourceCheck.errMsg };
    }

    const user = await getUser(openId);
    if (!user) {
      return { success: false, errMsg: '用户不存在' };
    }

    const beforePoints = user.currentPoints || 0;
    const afterPoints = beforePoints + amount;

    // 原子更新 users 集合积分
    await db.collection(USERS_COLLECTION).doc(user._id).update({
      data: {
        currentPoints: _.inc(amount),
        totalPoints: _.inc(amount),
        updatedAt: db.serverDate()
      }
    });

    return {
      success: true,
      data: {
        openId,
        changeAmount: amount,
        totalPoints: afterPoints
      }
    };
  } catch (e) {
    console.error('rewardPoints error', e);
    return { success: false, errMsg: e.message || '奖励积分失败' };
  }
};

// 扣除积分
const deductPoints = async (event) => {
  try {
    const { amount, source, description, extraData } = event;
    console.log('[deductPoints] start', { amount, source, description, extraData });

    const openId = getCurrentOpenId();
    console.log('[deductPoints] openId', openId);
    if (!openId) {
      return { success: false, errMsg: '未获取到用户 openId' };
    }

    const amountCheck = validateAmount(amount);
    if (!amountCheck.valid) {
      console.log('[deductPoints] amount invalid', amountCheck.errMsg);
      return { success: false, errMsg: amountCheck.errMsg };
    }

    const sourceCheck = validateSource(source, description);
    if (!sourceCheck.valid) {
      console.log('[deductPoints] source invalid', sourceCheck.errMsg);
      return { success: false, errMsg: sourceCheck.errMsg };
    }

    const user = await getUser(openId);
    if (!user) {
      console.log('[deductPoints] user not found', openId);
      return { success: false, errMsg: '用户不存在' };
    }

    const beforePoints = user.currentPoints || 0;
    console.log('[deductPoints] beforePoints', beforePoints);

    if (beforePoints < amount) {
      console.log('[deductPoints] not enough', beforePoints, amount);
      return { success: false, errCode: 'POINTS_NOT_ENOUGH', errMsg: '积分不足' };
    }

    const afterPoints = beforePoints - amount;

    // 原子更新 users 集合 currentPoints
    await db.collection(USERS_COLLECTION).doc(user._id).update({
      data: {
        currentPoints: _.inc(-amount),
        updatedAt: db.serverDate()
      }
    });
    console.log('[deductPoints] users currentPoints updated', { openId, change: -amount });

    // 同步写入 points_logs 扣除记录（仅作记录，不影响主流程）
    try {
      await addPointsLog({
        openId,
        type: POINTS_CHANGE_TYPE.DEDUCT,
        amount,
        taskType: extraData && extraData.taskType,
        taskId: extraData && extraData.taskId,
        description: description || source
      });
      console.log('[deductPoints] points_logs added');
    } catch (logErr) {
      console.error('[deductPoints] addPointsLog failed', logErr);
    }

    return {
      success: true,
      data: {
        openId,
        changeAmount: -amount,
        totalPoints: afterPoints
      }
    };
  } catch (e) {
    console.error('deductPoints error', e);
    return { success: false, errMsg: e.message || '扣除积分失败' };
  }
};

// 云函数入口函数
exports.main = async (event, context) => {
  const { type } = event;

  switch (type) {
    case 'getUserPoints':
      return await getUserPoints();
    case 'rewardPoints':
      return await rewardPoints(event);
    case 'deductPoints':
      return await deductPoints(event);
    default:
      return { success: false, errMsg: '未知云函数类型：' + type };
  }
};
