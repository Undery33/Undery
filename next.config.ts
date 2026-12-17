import type { NextConfig } from "next";

const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" };

const config: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/posts": ["./content/posts/**/*.md"],
    "/posts/*": ["./content/posts/**/*.md"],
    "/computer": ["./content/computer/**/*.md"],
    "/computer/*": ["./content/computer/**/*.md"],
    "/sitemap.xml": ["./content/computer/**/*.md", "./content/posts/**/*.md"],
    "/api/health": ["./build-info.json"],
  },
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/vrchat/christmas", destination: "/vrchat/christmas/index.html" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      { source: "/portfolio/:path*", headers: [noIndex] },
      { source: "/christmas/admin/:path*", headers: [noIndex, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/vrchat/christmas/:path*", headers: [noIndex, { key: "Cache-Control", value: "no-cache" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'" }] },
      { source: "/admin/:path*", headers: [noIndex] },
      { source: "/vrchat/admin", headers: [noIndex, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/api/auth/:path*", headers: [noIndex, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
      {
        source: "/admin/messages/:path*",
        headers: [noIndex, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default config;

