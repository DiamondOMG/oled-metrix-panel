import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ป้ายไฟ · Pixel Home",
    short_name: "Pixel Home",
    lang: "th",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#101011",
    theme_color: "#101011",
    icons: [
      { src: "/panel-192.png", sizes: "192x192", type: "image/png" },
      { src: "/panel-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
