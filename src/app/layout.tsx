import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import React from "react";

import "@/styles/style.css";
import "./globals.css";
import { SplashIntro } from "@/components/SplashIntro";
import { TooltipProvider } from "@/components/ui/tooltip";
import { iosStartupImages } from "@/lib/iosSplash";
import { splashInitScript } from "@/lib/splashIntro";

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

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1.0,
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Runs before first paint so dark users never see a light flash. Mirrors ThemeProvider's rules. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript + splashInitScript }} />
        <meta name="apple-mobile-web-app-title" content={siteName} />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
        />
        <meta name="mobile-web-app-capable" content="yes" />
        {/* iOS launch pictures for the home-screen app (black, like the logo intro that follows). */}
        {iosStartupImages().map((image) => (
          <link key={image.media} rel="apple-touch-startup-image" href={image.href} media={image.media} />
        ))}
      </head>
      <body
        className={`selection:bg-tomatom-300 dark:bg-black ${myCustomFont.className}`}
        suppressHydrationWarning
      >
        <SplashIntro />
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
