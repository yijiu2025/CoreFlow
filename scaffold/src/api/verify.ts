/**
 * 基础验证接口（图形验证码 / 邮箱验证码）
 *
 * 走 `/api/verify/v1/*`（后端 `api/verify/v1/verify.js`），与登录页、注册流程共用同一套
 * 实现 —— 这里不另写"改密专用验证码"，那会变成第二套 TTL / 频率 / 指纹规则。
 *
 * 两个端点的分工：
 * 1. `GET /generate-captcha`：拿图（SVG base64）与标识；标识同时是后续发码的
 *    **会话标识**（邮箱码与它绑定，防 A 流程的码被 B 流程复用）。
 * 2. `POST /verify-captcha`：校验图形码，**校验通过才发邮箱码**（`email` 可选）。
 *    图形码在这里的作用是"人机闸门"—— 挡住脚本拿别人邮箱刷验证码。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { get, post } from './http';

/** 图形验证码（图是 data URI，可直接塞 `<img src>`） */
export interface Captcha {
  captchaKey: string;
  captchaImage: string;
}

/**
 * 取一张图形验证码
 *
 * `no-store` 由服务端给：这张图每次都不一样，缓存住等于永远显示同一张。
 *
 * @returns 验证码标识与图片
 */
export function generateCaptcha(): Promise<Captcha> {
  return get<Captcha>('/api/verify/v1/generate-captcha');
}

/**
 * 校验图形验证码（可顺带发一封邮箱验证码）
 *
 * @param payload `captchaKey` + 用户输入 + 收件邮箱（不传就只校验、不发信）
 * @returns `emailSent` 表示是否真的发出了邮件
 */
export function verifyCaptcha(payload: {
  captchaKey: string;
  captchaValue: string;
  email?: string;
}): Promise<{ emailSent: boolean }> {
  return post<{ emailSent: boolean }>('/api/verify/v1/verify-captcha', payload);
}
