import withSerwist from "@serwist/next";
import withBundleAnalyzer from "@next/bundle-analyzer";
import { withSentryConfig } from "@sentry/nextjs";

let userConfig = undefined;
try {
  userConfig = await import("./v0-user-next.config");
} catch {
  // ignore error
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    webpackBuildWorker: true,
    parallelServerBuildTraces: true,
    parallelServerCompiles: true,
  },
  // TODO: remove this once we have a proper API
  rewrites: async () => {
    return [
      {
        source: "/api/portal/onboard/v2/token",
        destination:
          "https://onboard-ui.smartkeys.8429y94d.prd.fsapps.app/api/portal/onboard/v2/token",
      },
    ];
  },
};

const serwistConfig = {
  swSrc: "src/app/service-worker.ts",
  swDest: "public/service-worker.js",
  disable: process.env.NODE_ENV === "development",
};

mergeConfig(nextConfig, userConfig);

function mergeConfig(nextConfig, userConfig) {
  if (!userConfig) {
    return;
  }

  for (const key in userConfig) {
    if (
      typeof nextConfig[key] === "object" &&
      !Array.isArray(nextConfig[key])
    ) {
      nextConfig[key] = {
        ...nextConfig[key],
        ...userConfig[key],
      };
    } else {
      nextConfig[key] = userConfig[key];
    }
  }
}

const sentryConfig = {
  org: "teller-ye",
  project: "javascript-nextjs",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  disableLogger: false,
  automaticVercelMonitors: true,
};

const configWithSerwist = withSerwist(serwistConfig)(nextConfig);
const configWithBundleAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
})(configWithSerwist);

export default withSentryConfig(configWithBundleAnalyzer, sentryConfig);
