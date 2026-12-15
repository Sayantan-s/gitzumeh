// The Nest API (Better Auth + REST) is proxied so the browser talks to one origin:
// session cookies stay first-party and no CORS preflight sits on every request.
const API_ORIGIN = "http://localhost:3002";

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
  },
};

export default nextConfig;
