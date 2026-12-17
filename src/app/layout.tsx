import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import React from "react";

import "@/styles/style.css";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";

import ClientComponents from "./clientComps";
import Providers from "./providers";
import { myCustomFont } from "../lib/fonts";

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL;
const description =
  "OyaGist is a modern social platform for sharing, connecting, and discovering new content.";
const title = "OyaGist";
const siteName = "OyaGist";
const image = baseUrl + "/logo.png";

export const metadata: Metadata = {
  metadataBase: baseUrl ? new URL(baseUrl) : undefined,
  title: { default: title, template: `%s | ${siteName}` },
  description,
  openGraph: {
    images: [
      {
        url: image,
      },
    ],
    siteName,
    title,
    description,
    url: baseUrl,
    type: "website",
    locale: "en_US",
  },
  twitter: {
    images: [
      {
        url: image,
      },
    ],
    card: "summary_large_image",
    title,
    description,
  },
};

// The page's real background: `bg-background` in globals.css is hsl(0 0% 100%). A single colour, with
// no media query, so the tag can be changed from script (hooks/useThemeColor) and is not reset by
// navigation. Dark mode switches it to black from ThemeProvider. No other layout may export one.
const APP_BACKGROUND = "#ffffff";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1.0,
  viewportFit: "cover",
  themeColor: APP_BACKGROUND,
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d){var r=document.documentElement;r.classList.add("dark");r.style.colorScheme="dark";var s=function(){var m=document.querySelector('meta[name="theme-color"]:not([media])');if(m){m.setAttribute("content","#000000");return true}return false};if(!s()){var o=new MutationObserver(function(){if(s())o.disconnect()});o.observe(r,{childList:true,subtree:true});document.addEventListener("DOMContentLoaded",function(){o.disconnect()})}}}catch(e){}})();`;

export default function RootLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Runs before first paint so dark users never see a light flash, in the page or the status bar. Mirrors ThemeProvider's rules. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <meta name="apple-mobile-web-app-title" content={siteName} />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
        />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body
        className={`selection:bg-tomatom-300 dark:bg-black ${myCustomFont.className}`}
        suppressHydrationWarning
      >
        <Providers>
          <TooltipProvider delay={200}>
            <SpeedInsights />
            <ClientComponents>{children}</ClientComponents>
            {modal}
          </TooltipProvider>
        </Providers>
      </body>
    </html>
  );
}
