import withSerwist from "@serwist/next";
import withBundleAnalyzer from "@next/bundle-analyzer";
import { withSentryConfig } from "@sentry/nextjs";
import { fileURLToPath } from "node:url";

let userConfig = undefined;
try {
  userConfig = await import("./v0-user-next.config");
} catch {
  // ignore error
}

/** @type {import('next').NextConfig} */
const isVercelBuild = process.env.VERCEL === "1";
const enableExperimentalBuildParallelism =
  process.env.NEXT_EXPERIMENTAL_BUILD_PARALLELISM === "true";
const enableSentrySourceMapUpload =
  process.env.SENTRY_UPLOAD_SOURCEMAPS === "true";
const vscodeLanguageServerTypesEsm = fileURLToPath(
  new URL(
    "./node_modules/vscode-languageserver-types/lib/esm/main.js",
    import.meta.url
  )
);

const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  transpilePackages: ["@teller/open-finance-shared"],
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
    webpackBuildWorker: !isVercelBuild,
    parallelServerBuildTraces: enableExperimentalBuildParallelism,
    parallelServerCompiles: enableExperimentalBuildParallelism,
  },
  // TODO: remove this once we have a proper API
  rewrites: async () => {
    return [
      {
        source: "/api/portal/onboard/v2/token",
        destination: `${process.env.ONBOARD_API_URL || "https://onboard-ui.smartkeys.celcoin.production.fsapps.app"}/api/portal/onboard/v2/token`,
      },
      // PostHog asset and API rewrites
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
  webpack: config => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "vscode-languageserver-types": vscodeLanguageServerTypesEsm,
    };

    return config;
  },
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

const serwistConfig = {
  swSrc: "src/app/service-worker.ts",
  swDest: "public/service-worker.js",
  disable: process.env.NODE_ENV === "development",
};

const sentryConfig = {
  org: process.env.SENTRY_ORG || "teller-ye",
  project: process.env.SENTRY_PROJECT || "javascript-nextjs",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: false,
  sourcemaps: {
    disable: !enableSentrySourceMapUpload,
  },
  release: {
    create: enableSentrySourceMapUpload,
    finalize: enableSentrySourceMapUpload,
  },
  errorHandler: error => {
    console.warn("Sentry build step failed; continuing deployment.", error);
  },
  disableLogger: false,
  automaticVercelMonitors: true,
};

const configWithSerwist = withSerwist(serwistConfig)(nextConfig);
const configWithBundleAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
})(configWithSerwist);

export default withSentryConfig(configWithBundleAnalyzer, sentryConfig);
