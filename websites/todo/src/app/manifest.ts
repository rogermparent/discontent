import type { MetadataRoute } from "next";

/** What a phone's home screen needs to open this as an app of its own. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Todo",
    short_name: "Todo",
    description: "Todo lists that remember everything that happened to them.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#101216",
    theme_color: "#101216",
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
