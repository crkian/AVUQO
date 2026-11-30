import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  async redirects() {
    return [{source:"/products/sitemap.xml",destination:"/catalogue-sitemap.xml",permanent:true}];
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
