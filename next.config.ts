import type { NextConfig } from "next";

/** Pages are files. In development the API comes from `bun run start` on its own port. */
const config: NextConfig =
  process.env.NODE_ENV === "development"
    ? { rewrites: async () => [{ source: "/api/:path*", destination: "http://localhost:8787/api/:path*" }] }
    : { output: "export" };
export default config;
