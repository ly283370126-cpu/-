import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AuthProfile } from "../shared/types.js";
import type { AppConfig } from "./config.js";

interface WechatTokenResponse {
  access_token?: string;
  openid?: string;
  errcode?: number;
  errmsg?: string;
}

interface WechatUserResponse {
  openid?: string;
  nickname?: string;
  headimgurl?: string;
  errcode?: number;
  errmsg?: string;
}

const sessions = new Map<string, AuthProfile>();
const oauthStates = new Map<string, { roomCode: string; expiresAt: number }>();

export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((part) => {
      const [key, ...value] = part.trim().split("=");
      return [decodeURIComponent(key), decodeURIComponent(value.join("="))];
    })
  );
}

export function getSessionProfile(request: FastifyRequest): AuthProfile | null {
  const token = parseCookies(request.headers.cookie).wx_session;
  if (!token) return null;
  return sessions.get(token) ?? null;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig
) {
  const wechatReady = Boolean(config.wechatAppId && config.wechatAppSecret);

  app.get("/api/auth/config", async (request) => {
    const roomCode = roomFromRequestPath(request.url);
    return {
      mockAuth: config.mockAuth,
      wechatReady,
      loginUrl: `/api/wechat/login/${roomCode}`
    };
  });

  app.get("/api/auth/me", async (request) => ({
    authenticated: Boolean(getSessionProfile(request)),
    profile: getSessionProfile(request)
  }));

  app.get("/api/wechat/login/:roomCode", async (request, reply) => {
    const { roomCode } = request.params as { roomCode: string };
    const normalizedRoom = normalizeRoom(roomCode);
    if (config.mockAuth) {
      return reply.redirect(`/m/${normalizedRoom}`);
    }
    if (!wechatReady) {
      return reply.code(500).send({
        error: "微信网页授权未配置，请设置 WECHAT_APP_ID 和 WECHAT_APP_SECRET，或临时开启 MOCK_AUTH=true"
      });
    }

    const state = crypto.randomUUID().replaceAll("-", "");
    oauthStates.set(state, { roomCode: normalizedRoom, expiresAt: Date.now() + 5 * 60 * 1000 });
    const redirectUri = `${config.publicBaseUrl.replace(/\/$/, "")}/api/wechat/callback`;
    const params = new URLSearchParams({
      appid: config.wechatAppId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "snsapi_userinfo",
      state
    });

    return reply.redirect(`https://open.weixin.qq.com/connect/oauth2/authorize?${params.toString()}#wechat_redirect`);
  });

  app.get("/api/wechat/callback", async (request, reply) => {
    const { code, state } = request.query as { code?: string; state?: string };
    if (!code || !state) {
      return reply.code(400).send({ error: "微信授权回调缺少 code 或 state" });
    }

    const savedState = oauthStates.get(state);
    oauthStates.delete(state);
    if (!savedState || savedState.expiresAt < Date.now()) {
      return reply.code(400).send({ error: "微信授权状态已失效，请重新扫码" });
    }

    try {
      const token = await exchangeWechatToken(code, config);
      const profile = await fetchWechatProfile(token, config);
      const sessionToken = crypto.randomUUID();
      sessions.set(sessionToken, profile);
      reply.header(
        "Set-Cookie",
        `wx_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 8}`
      );
      return reply.redirect(`/m/${savedState.roomCode}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "微信授权失败";
      return reply.code(502).send({ error: message });
    }
  });
}

async function exchangeWechatToken(code: string, config: AppConfig): Promise<Required<Pick<WechatTokenResponse, "access_token" | "openid">>> {
  const params = new URLSearchParams({
    appid: config.wechatAppId,
    secret: config.wechatAppSecret,
    code,
    grant_type: "authorization_code"
  });
  const response = await fetch(`https://api.weixin.qq.com/sns/oauth2/access_token?${params.toString()}`);
  const json = (await response.json()) as WechatTokenResponse;
  if (!response.ok || json.errcode || !json.access_token || !json.openid) {
    throw new Error(json.errmsg || "微信 access_token 获取失败");
  }
  return { access_token: json.access_token, openid: json.openid };
}

async function fetchWechatProfile(
  token: Required<Pick<WechatTokenResponse, "access_token" | "openid">>,
  _config: AppConfig
): Promise<AuthProfile> {
  const params = new URLSearchParams({
    access_token: token.access_token,
    openid: token.openid,
    lang: "zh_CN"
  });
  const response = await fetch(`https://api.weixin.qq.com/sns/userinfo?${params.toString()}`);
  const json = (await response.json()) as WechatUserResponse;
  if (!response.ok || json.errcode || !json.openid) {
    throw new Error(json.errmsg || "微信用户信息获取失败");
  }
  return {
    openid: json.openid,
    nickname: json.nickname || "微信玩家",
    avatar: json.headimgurl || "🔥"
  };
}

function normalizeRoom(roomCode: string): string {
  return roomCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "MAIN";
}

function roomFromRequestPath(url: string): string {
  const parsed = new URL(url, "http://local");
  const room = parsed.searchParams.get("room") || "MAIN";
  return normalizeRoom(room);
}
