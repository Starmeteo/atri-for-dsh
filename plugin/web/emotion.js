/* ============================================================
 * ATRI 情绪/动作系统（模块化配置表）
 * atri_8 是 Live2D Cubism 3 模型：无情绪 expression 文件（exp3 均为服装部件切换），
 * 因此表情通过标准参数驱动（眉毛/眼睛/嘴/腮红/眼球/角度）。
 * 动作 = 程序化参数时间线（MOTIONS），可自由扩展；模型内置动作文件（dec-l/r）单独播放。
 * ============================================================ */
window.ATRIEmotion = (function () {
  // ---------------- 表情（参数驱动，情绪 → 目标参数） ----------------
  var FACE = {
    happy:        { ParamEyeRSmile: 0.9, ParamMouthForm: 0.55 },
    excited:      { ParamEyeRSmile: 1.0, ParamMouthForm: 0.7, ParamEyeBallX: 0.15 },
    elated:       { ParamEyeRSmile: 1.0, ParamMouthForm: 0.85, ParamEyeBallX: 0.2 },
    sad:          { ParamBrowLY: 0.5, ParamBrowRY: 0.5, ParamMouthForm: -0.5 },
    angry:        { ParamBrowLY: -0.6, ParamBrowRY: -0.6, ParamMouthForm: 0.5 },
    furious:      { ParamBrowLY: -0.8, ParamBrowRY: -0.8, ParamMouthForm: 0.7, ParamEyeBallY: -0.2 },
    question:     { ParamBrowLY: 0.4, ParamBrowRY: 0.4, ParamEyeBallX: 0.2, ParamEyeBallY: 0.15, ParamMouthForm: 0.25 },
    soft:         { ParamEyeRSmile: 0.5, ParamMouthForm: -0.25 },
    blush:        { ParamCheek: 1.0, ParamEyeRSmile: 0.7, ParamMouthForm: -0.2 },
    annoyed:      { ParamBrowLY: -0.45, ParamBrowRY: -0.45, ParamMouthForm: 0.35 },
    thinking:     { ParamBrowLY: 0.45, ParamBrowRY: 0.45, ParamEyeBallX: -0.25, ParamEyeBallY: 0.3, ParamMouthForm: -0.3 },
    surprised:    { ParamEyeLOpen: 1, ParamEyeROpen: 1, ParamMouthOpenY: 0.7, ParamBrowLY: -0.6, ParamBrowRY: -0.6 },
    disappointed: { ParamBrowLY: 0.4, ParamBrowRY: 0.4, ParamMouthForm: -0.55 },
    eyes_closed:  { ParamEyeLOpen: 0, ParamEyeROpen: 0, ParamEyeRSmile: 0.2 },
    indifferent:  { ParamEyeLOpen: 0.6, ParamEyeROpen: 0.6, ParamMouthForm: -0.3 },
    side:         { ParamAngleY: 0.35, ParamAngleZ: -0.12, ParamEyeBallX: 0.4 },
    winking:      { ParamEyeLOpen: 1, ParamEyeROpen: 0, ParamEyeRSmile: 0.7 },
    neutral:      {}
  }

  // 情绪 → 说话动作的幅度/速度
  var GESTURE = {
    angry:        { amp: 1.4, speed: 1.25 },
    furious:      { amp: 1.4, speed: 1.25 },
    excited:      { amp: 1.25, speed: 1.15 },
    elated:       { amp: 1.25, speed: 1.15 },
    happy:        { amp: 1.1, speed: 1.05 },
    sad:          { amp: 0.6, speed: 0.7 },
    soft:         { amp: 0.7, speed: 0.8 },
    question:     { amp: 0.9, speed: 0.9 },
    blush:        { amp: 0.8, speed: 0.8 },
    annoyed:      { amp: 1.2, speed: 1.1 },
    thinking:     { amp: 0.7, speed: 0.6 },
    surprised:    { amp: 1.3, speed: 1.3 },
    disappointed: { amp: 0.55, speed: 0.65 },
    eyes_closed:  { amp: 0.4, speed: 0.5 },
    indifferent:  { amp: 0.5, speed: 0.7 },
    side:         { amp: 0.55, speed: 0.6 },
    winking:      { amp: 1.0, speed: 1.0 },
    neutral:      { amp: 1, speed: 1 }
  }

  // ---------------- 动作（程序化参数时间线，LLM 标签驱动）
  // 每个动作：dur 毫秒 + 各参数的峰值（正弦回弹），可叠加在自然动作上
  var MOTIONS = {
    nod:      { dur: 900,  headX: 9,  headZ: 0,  bodyX: 0, bodyY: 0, desc: '点头' },
    bow:      { dur: 1100, headX: 16, headZ: 0,  bodyX: 0, bodyY: 0, desc: '鞠躬' },
    wave:     { dur: 1400, headX: 7,  headZ: 5,  bodyX: 6, bodyY: 0, desc: '挥手' },
    tilt:     { dur: 1200, headX: 0,  headZ: 13, bodyX: 0, bodyY: 0, desc: '歪头' },
    shake:    { dur: 1000, headX: 0,  headZ: 9,  bodyX: 0, bodyY: 0, desc: '摇头' },
    think:    { dur: 1700, headX: 3,  headZ: 4,  bodyX: 0, bodyY: 0, desc: '思考' },
    surprise: { dur: 900,  headX: -9, headZ: 0,  bodyX: 0, bodyY: 0, desc: '惊讶后仰' },
    stretch:  { dur: 1600, headX: -7, headZ: 4,  bodyX: 0, bodyY: 0, desc: '伸腰' },
    dance:    { dur: 3300, headX: 6,  headZ: 4,  bodyX: 8, bodyY: 4, desc: '跳舞（播放模型动作）', modelMotion: 'Dance' },
    idle:     { dur: 0, headX: 0, headZ: 0, bodyX: 0, bodyY: 0, desc: '无' },
  }

  // ---------------- 映射：动作名 → 默认情绪（未指定情绪时） ----------------
  var MOTION_TO_EMO = {
    nod: 'happy', bow: 'soft', wave: 'excited', tilt: 'question',
    shake: 'disappointed', think: 'thinking', surprise: 'surprised',
    stretch: 'neutral', dance: 'elated', idle: 'neutral'
  }

  return {
    FACE: FACE,
    GESTURE: GESTURE,
    MOTIONS: MOTIONS,
    MOTION_TO_EMO: MOTION_TO_EMO
  }
})()
