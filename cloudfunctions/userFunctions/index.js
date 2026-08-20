const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;
const USERS_COLLECTION = 'users';
const POINTS_LOG_COLLECTION = 'points_logs';
const INITIAL_POINTS = 60;
const WEEKLY_BONUS_POINTS = 60;
const MAX_WEEKLY_BONUS = 3;

/**
 * 获取当前调用用户的 openid
 */
function getCurrentOpenId() {
  const wxContext = cloud.getWXContext();
  return wxContext.OPENID;
}

/**
 * 获取日期所在年的周标识（如 "2026-W27"）
 */
function getWeekId(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const firstDay = new Date(year, 0, 1);
  const diff = d - firstDay;
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const week = Math.ceil((days + firstDay.getDay() + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * 确保 users 集合存在
 */
async function ensureCollection() {
  try {
    await db.createCollection(USERS_COLLECTION);
  } catch (e) {
    // 集合已存在或其他错误，忽略
  }
}

/**
 * 确保 points_logs 集合存在
 */
async function ensurePointsLogCollection() {
  try {
    await db.createCollection(POINTS_LOG_COLLECTION);
  } catch (e) {
    // 集合已存在，忽略
  }
}

/**
 * 写入积分变动日志
 */
async function addPointsLog({ openId, type, amount, description }) {
  await ensurePointsLogCollection();
  return await db.collection(POINTS_LOG_COLLECTION).add({
    data: {
      openId,
      type,
      amount: Math.abs(amount),
      description: description || '',
      createdAt: db.serverDate()
    }
  });
}

/**
 * 注册/初始化用户记录
 * 首次登录时赠送 INITIAL_POINTS 积分
 */
async function registerUser(event) {
  try {
    const openid = getCurrentOpenId();
    if (!openid) {
      return { success: false, errMsg: '未获取到用户 openid' };
    }

    await ensureCollection();

    const { nickName = '', avatarUrl = '' } = event.userInfo || {};

    // 查询是否已存在
    const existRes = await db.collection(USERS_COLLECTION)
      .where({ openid })
      .get();

    if (existRes.data && existRes.data.length > 0) {
      const user = existRes.data[0];
      // 更新昵称/头像（可能用户修改过）
      if (nickName || avatarUrl) {
        const updateData = {};
        if (nickName) updateData.nickName = nickName;
        if (avatarUrl) updateData.avatarUrl = avatarUrl;
        updateData.updatedAt = db.serverDate();
        await db.collection(USERS_COLLECTION).doc(user._id).update({ data: updateData });
      }
      return {
        success: true,
        data: {
          ...user,
          nickName: nickName || user.nickName,
          avatarUrl: avatarUrl || user.avatarUrl,
          isNew: false
        }
      };
    }

    // 新用户：创建记录并赠送初始积分
    const now = db.serverDate();
    const addRes = await db.collection(USERS_COLLECTION).add({
      data: {
        openid,
        nickName: nickName || '微信用户',
        avatarUrl: avatarUrl || '',
        currentPoints: INITIAL_POINTS,
        totalPoints: INITIAL_POINTS,
        weeklyBonusCount: 0,
        lastWeeklyBonusDate: now.toISOString ? now.toISOString() : new Date().toISOString(),
        createdAt: now,
        updatedAt: now
      }
    });

    return {
      success: true,
      data: {
        _id: addRes._id,
        openid,
        nickName: nickName || '微信用户',
        avatarUrl: avatarUrl || '',
        currentPoints: INITIAL_POINTS,
        totalPoints: INITIAL_POINTS,
        createdAt: new Date(),
        updatedAt: new Date(),
        isNew: true
      }
    };
  } catch (e) {
    console.error('registerUser error', e);
    return { success: false, errMsg: e.message || '用户注册失败' };
  }
}

/**
 * 查询当前用户记录
 */
async function getUser() {
  try {
    const openid = getCurrentOpenId();
    if (!openid) {
      return { success: false, errMsg: '未获取到用户 openid' };
    }

    await ensureCollection();

    const res = await db.collection(USERS_COLLECTION)
      .where({ openid })
      .get();

    if (res.data && res.data.length > 0) {
      return { success: true, data: res.data[0] };
    }
    return { success: false, errCode: 'USER_NOT_FOUND', errMsg: '用户不存在' };
  } catch (e) {
    console.error('getUser error', e);
    return { success: false, errMsg: e.message || '查询用户失败' };
  }
}

/**
 * 检查并赠送每周首登积分奖励
 * 每周首次登录赠送 WEEKLY_BONUS_POINTS 积分，最多 MAX_WEEKLY_BONUS 次
 */
async function checkWeeklyBonus() {
  try {
    const openid = getCurrentOpenId();
    if (!openid) {
      return { success: false, errMsg: '未获取到用户 openid' };
    }

    await ensureCollection();

    const res = await db.collection(USERS_COLLECTION).where({ openid }).get();
    if (!res.data || res.data.length === 0) {
      return { success: false, errCode: 'USER_NOT_FOUND', errMsg: '用户不存在' };
    }

    const user = res.data[0];

    // 检查是否已达每周奖励上限
    const weeklyBonusCount = user.weeklyBonusCount || 0;
    if (weeklyBonusCount >= MAX_WEEKLY_BONUS) {
      return { success: true, data: { granted: false, reason: '已达每周奖励上限', weeklyBonusCount } };
    }

    // 检查是否本周已领取
    const now = new Date();
    const currentWeekId = getWeekId(now);
    const lastWeeklyBonusDate = user.lastWeeklyBonusDate;
    if (lastWeeklyBonusDate) {
      const lastWeekId = getWeekId(lastWeeklyBonusDate);
      if (lastWeekId === currentWeekId) {
        return { success: true, data: { granted: false, reason: '本周已领取', weeklyBonusCount } };
      }
    }

    // 赠送每周奖励积分
    await db.collection(USERS_COLLECTION).doc(user._id).update({
      data: {
        currentPoints: _.inc(WEEKLY_BONUS_POINTS),
        totalPoints: _.inc(WEEKLY_BONUS_POINTS),
        weeklyBonusCount: _.inc(1),
        lastWeeklyBonusDate: now.toISOString(),
        updatedAt: db.serverDate()
      }
    });

    const newCount = weeklyBonusCount + 1;

    // 记录积分变动日志
    try {
      await addPointsLog({
        openId: openid,
        type: 'reward',
        amount: WEEKLY_BONUS_POINTS,
        description: `每周首登奖励 (${newCount}/${MAX_WEEKLY_BONUS})`
      });
    } catch (logErr) {
      console.error('[checkWeeklyBonus] addPointsLog failed', logErr);
    }

    return {
      success: true,
      data: {
        granted: true,
        amount: WEEKLY_BONUS_POINTS,
        weeklyBonusCount: newCount,
        maxBonus: MAX_WEEKLY_BONUS
      }
    };
  } catch (e) {
    console.error('checkWeeklyBonus error', e);
    return { success: false, errMsg: e.message || '每周奖励检查失败' };
  }
}

// 云函数入口函数
exports.main = async (event, context) => {
  const { type } = event;

  switch (type) {
    case 'registerUser':
      return await registerUser(event);
    case 'getUser':
      return await getUser();
    case 'checkWeeklyBonus':
      return await checkWeeklyBonus();
    default:
      return { success: false, errMsg: '未知云函数类型：' + type };
  }
};
