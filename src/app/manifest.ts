import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "teller",
    name: "Teller - Aposente sua conta bancária",
    short_name: "Teller",
    description:
      "Sua solução Open Finance para gerenciar todas as suas contas bancárias",
    start_url: "/",
    lang: "pt-BR",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FFFFFF",
    theme_color: "#7BEDFF",
    categories: ["finance", "banking", "investing", "retirement"],
    icons: [
      {
        src: "/icons/Teller-384x384.png",
        sizes: "384x384",
        type: "image/png",
        purpose: "maskable",
      },
      {
        purpose: "maskable",
        sizes: "512x512",
        src: "icon512_maskable.png",
        type: "image/png",
      },
      {
        purpose: "any",
        sizes: "512x512",
        src: "icon512_rounded.png",
        type: "image/png",
      },
    ],
  };
}
