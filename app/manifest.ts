import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OpenBank Brasil",
    short_name: "OpenBank",
    description: "Sua solução Open Finance para gerenciar todas as suas contas bancárias",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0070af",
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/icons/icon-384x384.png",
        sizes: "384x384",
        type: "image/png",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  }
}

