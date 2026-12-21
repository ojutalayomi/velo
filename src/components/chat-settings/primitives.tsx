"use client";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Link as LinkIcon,
} from "lucide-react";
import Link from "next/link";
import React, { useMemo } from "react";

import { Attachment, MessageAttributes } from "@/lib/types/type";
import { cn } from "@/lib/utils";

/** Full-height page shell shared by the DM and group settings screens. */
export const SettingsShell: React.FC<{
  title: string;
  onBack: () => void;
  children?: React.ReactNode;
}> = ({ title, onBack, children }) => (
  <div className="absolute z-10 flex size-full max-h-screen min-h-screen flex-1 flex-col overflow-hidden bg-slate-50 tablets1:w-1/2 dark:bg-black">
    <header className="flex shrink-0 items-center gap-1 border-b border-black/5 bg-white/85 px-2 py-2 backdrop-blur-md dark:border-white/10 dark:bg-zinc-950/85">
      <button
        type="button"
        onClick={onBack}
        aria-label="Go back"
        className="flex size-10 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-brand dark:text-gray-200 dark:hover:bg-white/10"
      >
        <ArrowLeft className="size-5" />
      </button>
      <h1 className="text-base font-semibold tracking-tight text-gray-900 dark:text-white">{title}</h1>
    </header>
    <div className="flex-1 overflow-y-auto overscroll-contain">
      <main className="mx-auto w-full max-w-xl space-y-7 px-4 pb-16 pt-5">{children}</main>
    </div>
  </div>
);

export const SettingsSection: React.FC<{
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, action, children }) => (
  <section>
    {(title || action) && (
      <div className="mb-2 flex items-center justify-between px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400">
          {title}
        </h2>
        {action}
      </div>
    )}
    <div className="divide-y divide-black/5 overflow-hidden rounded-3xl bg-white shadow-xs ring-1 ring-black/5 dark:divide-white/10 dark:bg-zinc-900 dark:ring-white/10">
      {children}
    </div>
  </section>
);

type Tone = "brand" | "amber" | "blue" | "green" | "purple" | "pink" | "red";
const TONES: Record<Tone, string> = {
  brand: "bg-brand/10 text-brand",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400",
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400",
  green: "bg-green-50 text-green-600 dark:bg-green-950 dark:text-green-400",
  purple: "bg-purple-50 text-purple-600 dark:bg-purple-950 dark:text-purple-400",
  pink: "bg-pink-50 text-pink-600 dark:bg-pink-950 dark:text-pink-400",
  red: "bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400",
};

/** A single settings line: tinted icon, title + subtitle, and a trailing control. */
export const SettingsRow: React.FC<{
  icon: React.ElementType;
  tone?: Tone;
  title: string;
  description?: React.ReactNode;
  destructive?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}> = ({ icon: Icon, tone = "brand", title, description, destructive, onClick, children }) => {
  const body = (
    <>
      <div className="flex min-w-0 items-center gap-3.5">
        <div
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-2xl",
            TONES[destructive ? "red" : tone]
          )}
        >
          <Icon size={19} />
        </div>
        <div className="min-w-0">
          <h3
            className={cn(
              "text-[15px] font-medium leading-tight",
              destructive ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"
            )}
          >
            {title}
          </h3>
          {description && (
            <p className="mt-0.5 truncate text-[13px] text-gray-500 dark:text-gray-400">{description}</p>
          )}
        </div>
      </div>
      {children}
    </>
  );
  const base = "flex min-h-[68px] w-full items-center justify-between gap-4 px-4 py-3 text-left";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        base,
        "transition-colors hover:bg-black/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand dark:hover:bg-white/5"
      )}
    >
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  );
};

/** Small outlined button used for trailing actions inside a row. */
export const RowButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  className,
  ...props
}) => (
  <button
    type="button"
    {...props}
    className={cn(
      "shrink-0 rounded-full border border-black/10 px-3.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-brand dark:border-white/15 dark:text-gray-200 dark:hover:bg-white/10",
      className
    )}
  />
);

/** Top card of a settings page: banner, avatar overlapping it, name and a status line. */
export const SettingsHero: React.FC<{
  avatar: React.ReactNode;
  name: string;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ avatar, name, subtitle, badge, children }) => (
  <section className="overflow-hidden rounded-3xl bg-white text-center shadow-xs ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
    <div className="h-20 bg-linear-to-br from-brand/30 via-brand/10 to-transparent" />
    <div className="-mt-12 px-6 pb-6">
      <div className="relative mx-auto mb-3 size-fit rounded-full ring-4 ring-white dark:ring-zinc-900">
        {avatar}
        {badge && <div className="absolute bottom-0 right-0">{badge}</div>}
      </div>
      <h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">{name}</h2>
      {subtitle && (
        <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
          {subtitle}
        </p>
      )}
      {children}
    </div>
  </section>
);

const URL_REGEX = /(https?:\/\/[^\s]+)/g;

export const useSharedMedia = (messages: MessageAttributes[] | undefined, chatId?: string) =>
  useMemo(() => {
    const chatMessages = (messages?.filter((m) => m.chatId === chatId) ??
      []) as MessageAttributes[];
    const newestFirst = [...chatMessages].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const media: Attachment[] = [];
    const docs: Attachment[] = [];
    const links: string[] = [];
    const counts = { media: 0, docs: 0, links: 0 };

    for (const msg of newestFirst) {
      for (const att of msg.attachments ?? []) {
        if (typeof att === "string") continue;
        const kind = att.type?.split("/")[0];
        if (kind === "image" || kind === "video") {
          counts.media++;
          if (media.length < 4) media.push(att);
        } else if (kind !== "audio") {
          counts.docs++;
          if (docs.length < 2) docs.push(att);
        }
      }
      const found = msg.content?.match(URL_REGEX) ?? [];
      counts.links += found.length;
      for (const url of found) if (links.length < 2) links.push(url);
    }
    return { media, docs, links, counts };
  }, [messages, chatId]);

/** Preview card linking to the full media page. */
export const SharedMediaSection: React.FC<{
  href: string;
  data: ReturnType<typeof useSharedMedia>;
}> = ({ href, data }) => {
  const empty = !data.media.length && !data.docs.length && !data.links.length;
  const label = "flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-400";
  const chip =
    "flex items-center gap-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-700 dark:bg-zinc-950 dark:text-gray-300";
  return (
    <SettingsSection
      title="Media, links & docs"
      action={
        <Link
          href={href}
          className="flex items-center gap-0.5 text-xs font-medium text-brand hover:underline"
        >
          See all <ChevronRight size={14} />
        </Link>
      }
    >
      {data.media.length > 0 && (
        <div className="space-y-2 p-4">
          <div className={label}>
            <ImageIcon size={14} className="text-brand" /> Media ({data.counts.media})
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {data.media.map((att, i) => (
              <div
                key={i}
                className="relative aspect-square overflow-hidden rounded-lg bg-gray-100 dark:bg-zinc-950"
              >
                {att.type?.startsWith("video") ? (
                  <video src={att.url} className="size-full object-cover" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={att.url} alt={att.name} className="size-full object-cover" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {data.docs.length > 0 && (
        <div className="space-y-2 p-4">
          <div className={label}>
            <FileText size={14} className="text-brand" /> Documents ({data.counts.docs})
          </div>
          {data.docs.map((att, i) => (
            <div key={i} className={chip}>
              <FileText size={16} className="shrink-0 text-brand" />
              <span className="truncate">{att.name}</span>
            </div>
          ))}
        </div>
      )}
      {data.links.length > 0 && (
        <div className="space-y-2 p-4">
          <div className={label}>
            <LinkIcon size={14} className="text-blue-500" /> Links ({data.counts.links})
          </div>
          {data.links.map((url, i) => (
            <div key={i} className={chip}>
              <LinkIcon size={16} className="shrink-0 text-blue-500" />
              <span className="truncate">{url}</span>
            </div>
          ))}
        </div>
      )}
      {empty && (
        <p className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
          No media, links, or documents yet
        </p>
      )}
    </SettingsSection>
  );
};
