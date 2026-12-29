import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/baloo-bhaijaan-2";
import "@fontsource/noto-nastaliq-urdu/arabic-500.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Shell } from "@/components/shell";
import { themes, themeScript } from "@/lib/themes";

const description =
  "See where University Road is dug up, check traffic and daily halat, and report a problem to the right office in Karachi.";
export const metadata: Metadata = {
  metadataBase: new URL("https://karachi-pulse-tau.vercel.app"),
  title: { default: "Karachi Pulse | کراچی کی نبض", template: "%s | Karachi Pulse" },
  description,
  openGraph: { type: "website", siteName: "Karachi Pulse", title: "Karachi Pulse", description },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = {
  themeColor: themes[0].chrome,
  width: "device-width",
  initialScale: 1,
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: themeScript,
          }}
        />
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
