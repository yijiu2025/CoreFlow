/**
 * 夹具应用：被 import 时打标记，模拟"已卸载但源码还在磁盘"的应用。
 */
globalThis.__appConfigLoadedGone = true;

const goneFixtureConfig = { app_id: 'gone', name: '已卸载夹具', default_role: null };

export default goneFixtureConfig;
