import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    const store = new URL(process.env.MESSAGE_STOREFRONT_ORIGIN || "https://directsourcehome.com").origin;
    return [{source:"/messages/:path*",headers:[{key:"Content-Security-Policy",value:
      "frame-ancestors 'self' " + store + " https://www.directsourcehome.com"}]}];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co" },
      { protocol: "https", hostname: "cdn.shopify.com" }
    ]
  }
};

export default nextConfig;
