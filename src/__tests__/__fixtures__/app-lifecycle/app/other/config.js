/**
 * 夹具应用：被 import 时打标记，正常应用配置。
 */
globalThis.__appConfigLoadedOther = true;

const otherFixtureConfig = { app_id: 'other', name: '其它夹具', default_role: null };

export default otherFixtureConfig;
