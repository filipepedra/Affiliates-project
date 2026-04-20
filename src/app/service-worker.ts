/// <reference lib="webworker" />
import { CacheableResponsePlugin } from "@serwist/cacheable-response";
import { ExpirationPlugin } from "@serwist/expiration";
import {
  CacheFirst,
  NetworkFirst,
  StaleWhileRevalidate,
} from "@serwist/strategies";
import type { RouteMatchCallbackOptions } from "@serwist/core";
import type { PrecacheEntry } from "@serwist/precaching";
import { installSerwist } from "@serwist/sw";

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[];
};

installSerwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // API routes
    {
      urlPattern: /^https:\/\/api\./i,
      handler: new NetworkFirst({
        networkTimeoutSeconds: 10,
        cacheName: "api-cache",
        matchOptions: {
          ignoreVary: true,
        },
      }),
    },
    // Next.js emits hashed bundle names under /_next/static, so CacheFirst is safe here.
    {
      urlPattern: ({ url, request }: RouteMatchCallbackOptions) =>
        (request.destination === "script" || request.destination === "style") &&
        url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({
        cacheName: "next-static-bundles",
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200],
          }),
          new ExpirationPlugin({
            maxEntries: 120,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
          }),
        ],
      }),
    },
    // App bundles and styles should prioritize fresh network responses.
    {
      urlPattern: ({ url, request }: RouteMatchCallbackOptions) =>
        (request.destination === "script" || request.destination === "style") &&
        !url.pathname.startsWith("/_next/static/"),
      handler: new NetworkFirst({
        cacheName: "app-bundles",
        networkTimeoutSeconds: 5,
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200],
          }),
          new ExpirationPlugin({
            maxEntries: 60,
            maxAgeSeconds: 24 * 60 * 60, // 1 day
          }),
        ],
      }),
    },
    // Static media assets
    {
      urlPattern: /\.(png|jpg|jpeg|svg|gif|ico|woff2?)$/i,
      handler: new CacheFirst({
        cacheName: "static-media-assets",
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200],
          }),
          new ExpirationPlugin({
            maxEntries: 200,
            maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
          }),
        ],
      }),
    },
    // HTML pages
    {
      urlPattern: /\/$/,
      handler: new NetworkFirst({
        cacheName: "pages",
        networkTimeoutSeconds: 5,
      }),
    },
    // Fallback route
    {
      urlPattern: ({ url }: RouteMatchCallbackOptions) =>
        !url.pathname.startsWith("/api/"),
      handler: new StaleWhileRevalidate({
        cacheName: "others",
      }),
    },
  ],
});
