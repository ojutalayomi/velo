// profile/layout.tsx
import { Metadata } from "next";

import { getUser } from "./action";

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL!;
const defaultDescription =
  "OyaGist is a modern social platform for sharing, connecting, and discovering new content.";
const defaultTitle = "OyaGist";
const siteName = "OyaGist";
const defaultImage = baseUrl + "/logo.png";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const user = await getUser(username);

  const title = `${user.name || defaultTitle} - ${defaultTitle}`;
  const description = user.bio || defaultDescription;
  const image = user.displayPicture || defaultImage;

  return {
    title: { absolute: title },
    description,
    openGraph: {
      images: [{ url: image }],
      siteName,
      title,
      description,
      url: baseUrl,
      type: "website",
      locale: "en_US",
    },
    twitter: {
      images: [{ url: image }],
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
