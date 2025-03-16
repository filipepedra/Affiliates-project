import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Teller - Retire your bank",
    short_name: "Teller",
    description:
      "Sua solução Open Finance para gerenciar todas as suas contas bancárias",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0070af",
    categories: ["finance", "banking", "investing", "retirement"],
    icons: [
      {
        src: "/icons/Teller-384x384.png",
        sizes: "384x384",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/Teller-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
