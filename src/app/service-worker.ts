/// <reference lib="webworker" />
import {
  CacheFirst,
  NetworkFirst,
  StaleWhileRevalidate,
} from "@serwist/strategies";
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
    // Static assets
    {
      urlPattern: /\.(js|css|png|jpg|jpeg|svg|gif|ico|woff2?)$/i,
      handler: new CacheFirst({
        cacheName: "static-assets",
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
      urlPattern: /.*/,
      handler: new StaleWhileRevalidate({
        cacheName: "others",
      }),
    },
  ],
});
