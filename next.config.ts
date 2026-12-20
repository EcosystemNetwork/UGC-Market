import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // Keep this to the project folder: Turbopack may watch everything under the root.
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
};

export default nextConfig;
