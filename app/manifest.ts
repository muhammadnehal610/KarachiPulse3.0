import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Karachi Pulse",
    short_name: "Karachi Pulse",
    description: "University Road, traffic and daily halat for Karachi.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b2733",
    theme_color: "#0b2733",
    icons: [
      { src: "/brand/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
