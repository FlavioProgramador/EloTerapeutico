import type { NextConfig } from "next";

import { NON_PAGE_CSP } from "./src/lib/security/csp";

// O Content-Security-Policy das páginas não fica aqui: ele leva um nonce novo a
// cada requisição e é montado em src/proxy.ts (ver src/lib/security/csp.ts).
const sharedHeaders = [
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(self), display-capture=(), geolocation=()",
  },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: sharedHeaders },
      {
        // Respostas JSON do BFF não rodam script nem são embutidas.
        source: "/api/:path*",
        headers: [{ key: "Content-Security-Policy", value: NON_PAGE_CSP }],
      },
    ];
  },
};

export default nextConfig;
