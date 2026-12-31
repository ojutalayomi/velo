import type { Metadata } from "next";

import AffiliatesClient from "./AffiliatesClient";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = `@${decodeURIComponent((await params).username).replace(/^@/, "")}`;
  return { title: `Affiliates of ${handle}`, description: `People who belong to ${handle} on OyaGist.` };
}

export default async function AffiliatesPage({ params }: Props) {
  return <AffiliatesClient username={decodeURIComponent((await params).username)} />;
}
