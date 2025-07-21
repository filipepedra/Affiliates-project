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
    background_color: "#e1ebfd",
    theme_color: "#02298C",
    categories: ["finance", "banking", "investing", "retirement"],
    icons: [
      {
        src: "/icons/icone_app.svg",
        sizes: "384x384",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
