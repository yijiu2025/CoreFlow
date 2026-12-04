/**
 * 夹具应用：被 import 时打标记，正常应用配置。
 */
globalThis.__appConfigLoadedNotice = true;

const noticeFixtureConfig = { app_id: 'notice', name: '通知夹具', default_role: null };

export default noticeFixtureConfig;
