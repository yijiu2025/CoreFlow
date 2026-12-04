/**
 * 只用于断言"路由文件有没有被 import"：import 期就打标记。
 */
globalThis.__apiRouteLoadedNotice = true;

async function noticeRoutes() {}

export default noticeRoutes;
