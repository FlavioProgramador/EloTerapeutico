import type { NextConfig } from "next";

function liveKitConnectSource(): string[] {
  const configured = process.env.LIVEKIT_URL?.trim();
  if (!configured) return [];
  try {
    const parsed = new URL(configured);
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (local && ["ws:", "http:"].includes(parsed.protocol)) {
      // `livekit-server --dev` na própria máquina, só para desenvolvimento.
      return [`http://${parsed.host}`, `ws://${parsed.host}`];
    }
    if (!["wss:", "https:"].includes(parsed.protocol)) return [];
    const sources = [`https://${parsed.host}`, `wss://${parsed.host}`];
    // O LiveKit Cloud troca de região em falhas e reconexões usando
    // <projeto>.<região>.production.livekit.cloud. O CSP não aceita curinga
    // no meio do host, então liberamos só o domínio de produção do LiveKit Cloud.
    if (parsed.hostname.endsWith(".livekit.cloud")) {
      sources.push(
        "https://*.production.livekit.cloud",
        "wss://*.production.livekit.cloud",
      );
    }
    return sources;
  } catch {
    return [];
  }
}

const liveKitSources = liveKitConnectSource();
const connectSources = ["'self'", ...liveKitSources].join(" ");
const scripts = [
  "'self'",
  "'unsafe-inline'",
  ...(process.env.NODE_ENV === "development" ? ["'unsafe-eval'"] : []),
].join(" ");

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scripts}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  `connect-src ${connectSources}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
          {
            key: "Permissions-Policy",
            value:
              "camera=(self), microphone=(self), display-capture=(), geolocation=()",
          },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
