import "dotenv/config";
import os from "node:os";

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  detectedLanIp: string | null;
  maxPlayers: number;
  roundSeconds: number;
  hostPin: string;
  mockAuth: boolean;
  wechatAppId: string;
  wechatAppSecret: string;
}

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function isPrivateIPv4(address: string): boolean {
  const parts = address.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return false;
  const [first, second] = parts;
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

function isUsableIPv4(address: string): boolean {
  return (
    address !== "127.0.0.1" &&
    !address.startsWith("169.254.") &&
    !address.startsWith("0.") &&
    !address.startsWith("198.18.") &&
    !address.startsWith("198.19.")
  );
}

export function detectLanIPv4(): string | null {
  const candidates: string[] = [];
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal && isUsableIPv4(address.address)) {
        candidates.push(address.address);
      }
    }
  }

  return candidates.find(isPrivateIPv4) ?? candidates[0] ?? null;
}

function resolvePublicBaseUrl(port: number): { publicBaseUrl: string; detectedLanIp: string | null } {
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  if (configured && !["auto", "lan", "local"].includes(configured.toLowerCase())) {
    return { publicBaseUrl: configured.replace(/\/$/, ""), detectedLanIp: null };
  }

  const detectedLanIp = detectLanIPv4();
  return {
    publicBaseUrl: detectedLanIp ? `http://${detectedLanIp}:${port}` : `http://localhost:${port}`,
    detectedLanIp
  };
}

const port = intFromEnv("PORT", 3001);
const publicAddress = resolvePublicBaseUrl(port);

export const config: AppConfig = {
  port,
  publicBaseUrl: publicAddress.publicBaseUrl,
  detectedLanIp: publicAddress.detectedLanIp,
  maxPlayers: intFromEnv("MAX_PLAYERS", 50),
  roundSeconds: intFromEnv("ROUND_SECONDS", 75),
  hostPin: process.env.HOST_PIN ?? "2468",
  mockAuth: process.env.MOCK_AUTH !== "false",
  wechatAppId: process.env.WECHAT_APP_ID ?? "",
  wechatAppSecret: process.env.WECHAT_APP_SECRET ?? ""
};
