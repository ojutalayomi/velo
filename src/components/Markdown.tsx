"use client";
import { Check, Copy } from "lucide-react";
import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import MarkdownComponent from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { coldarkDark, ghcolors } from "react-syntax-highlighter/dist/esm/styles/prism";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

import { useTheme } from "@/app/providers/ThemeProvider";

/**
 * Helper function to recursively extract text content from nested React children/nodes.
 * This is CRITICAL when using plugins like rehype-highlight, which inject elements (objects)
 * that break simple Array.join('') and lead to the [object Object] error.
 * @param children The children array/object passed to the component.
 * @returns A concatenated string of all text content.
 */
const getStringContent = (children: React.ReactNode): string => {
  return React.Children.toArray(children).reduce((acc: string, child) => {
    // 💡 FIX 1: Explicitly type accumulator as string
    if (typeof child === "string") {
      return acc + child;
    }

    // If the child is a React element, recursively look inside its props.children
    if (
      React.isValidElement(child) &&
      child.props &&
      (child.props as { children: React.ReactNode }).children
    ) {
      // 💡 FIX 2: Ensure the result of the recursive call is treated as a string before concatenation
      return (
        acc + (getStringContent((child.props as { children: React.ReactNode }).children) as string)
      );
    }

    // Convert numbers/bigints/etc. to string for concatenation. This addresses the "Type 'number' is not assignable to type 'string'"
    if (typeof child === "number" || typeof child === "bigint") {
      return acc + String(child);
    }

    // For any other unexpected object, try simple string conversion as a last resort
    // but the recursive call above should cover most cases.
    return acc + "";
  }, "");
};

const CodeBlock: React.FC<{ language: string; code: string; isDark: boolean }> = ({
  language,
  code,
  isDark,
}) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-3 w-full max-w-full overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-700 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-zinc-100 px-3 py-1.5 dark:border-neutral-700 dark:bg-zinc-950">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium lowercase tracking-wide text-neutral-500 dark:text-neutral-400">
          <span aria-hidden className="size-2 rounded-full bg-brand/70" />
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Code copied" : "Copy code"}
          className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
            copied
              ? "text-green-600 dark:text-green-400"
              : "text-neutral-500 hover:bg-zinc-200 hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-zinc-700 dark:hover:text-neutral-200"
          }`}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <SyntaxHighlighter
        style={isDark ? coldarkDark : ghcolors}
        language={language}
        PreTag="div"
        customStyle={{
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          margin: 0,
          background: "transparent",
          padding: "0.875rem 1rem",
          fontSize: "0.8125rem",
          lineHeight: 1.6,
          border: "none",
          overflowX: "auto",
        }}
        codeTagProps={{
          className: "before:content-none after:content-none", 
          style: { fontFamily: "inherit", background: "transparent" } 
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
};

const MENTION_HREF = /^\/([\w]+)\?src=mention_click$/;
const NON_LINKABLE_MENTIONS = new Set(["all", "ai"]);
const mentionClass =
  "rounded bg-brand/10 px-0.5 font-semibold text-brand no-underline transition-all duration-150";

/**
 * Turns confirmed `@username` mentions into links, leaving code blocks and inline code alone.
 * Only usernames in `mentionUsernames` are converted, matching the non-Markdown renderer.
 */
const linkMentions = (text: string, mentionUsernames?: string[]) => {
  if (!mentionUsernames?.length) return text;
  const allowed = new Set(mentionUsernames.map((u) => u.toLowerCase()));
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((segment, i) =>
      i % 2 === 1
        ? segment
        : segment.replace(/(^|[^\w@])@(\w+)/g, (match, before: string, name: string) =>
            allowed.has(name.toLowerCase())
              ? `${before}[@${name}](/${name}?src=mention_click)`
              : match
          )
    )
    .join("");
};

export const Markdown = ({
  children,
  mentionUsernames,
}: {
  children: string;
  /** Usernames that were really mentioned in this message; only these get highlighted. */
  mentionUsernames?: string[];
}) => {
  const theme = useTheme();
  const isDark = theme.resolvedTheme === "dark";
  return (
    <MarkdownComponent
      remarkPlugins={[remarkGfm, remarkBreaks]}
      rehypePlugins={[rehypeRaw, rehypeHighlight]}
      components={{
        // Let our own code block own the styling instead of the default <pre>
        pre({ children }) {
          return <>{children}</>;
        },
        code({ className, children }) {
          const match = /language-(\w+)/.exec(className || "");
          const codeString = getStringContent(children);
          return match ? (
            <CodeBlock
              language={match[1]}
              code={codeString.replace(/\n$/, "")}
              isDark={isDark}
            />
          ) : (
            <code className="rounded bg-black/10 px-1.5 py-0.5 font-mono text-[0.85em] before:content-none after:content-none dark:bg-white/10">
              {codeString}
            </code>
          );
        },
        // Compact, chat-sized text: the typography plugin's defaults are made for articles.
        p({ children }) {
          return <p className="my-1.5 leading-snug first:mt-0 last:mb-0 wrap-break-word">{children}</p>;
        },
        h1({ children }) {
          return <h1 className="mb-1 mt-3 text-lg font-bold leading-tight first:mt-0">{children}</h1>;
        },
        h2({ children }) {
          return <h2 className="mb-1 mt-3 text-base font-bold leading-tight first:mt-0">{children}</h2>;
        },
        h3({ children }) {
          return <h3 className="mb-1 mt-2.5 text-[15px] font-semibold leading-tight first:mt-0">{children}</h3>;
        },
        h4({ children }) {
          return <h4 className="mb-1 mt-2 text-sm font-semibold leading-tight first:mt-0">{children}</h4>;
        },
        ul({ children, className }) {
          // Task lists (`- [ ] item`) get no bullets.
          const tasks = className?.includes("contains-task-list");
          return (
            <ul className={`my-1.5 space-y-0.5 pl-5 first:mt-0 last:mb-0 ${tasks ? "list-none pl-1" : "list-disc marker:text-brand/70"}`}>
              {children}
            </ul>
          );
        },
        ol({ children }) {
          return (
            <ol className="my-1.5 list-decimal space-y-0.5 pl-5 first:mt-0 last:mb-0 marker:font-medium marker:text-brand/70">
              {children}
            </ol>
          );
        },
        li({ children, className }) {
          const task = className?.includes("task-list-item");
          return <li className={`my-0 pl-0.5 leading-snug ${task ? "flex items-start gap-2 pl-0" : ""}`}>{children}</li>;
        },
        input({ type, checked }) {
          // The checkbox of a task list item: shown, never editable.
          if (type !== "checkbox") return null;
          return (
            <input
              type="checkbox"
              checked={!!checked}
              readOnly
              disabled
              aria-label={checked ? "Done" : "Not done"}
              className="mt-[0.2em] size-3.5 shrink-0 accent-brand"
            />
          );
        },
        strong({ children }) {
          return <strong className="font-semibold">{children}</strong>;
        },
        a({ href, children }) {
          const mention = href ? MENTION_HREF.exec(href) : null;
          if (mention) {
            // @all and @ai aren't profiles, so highlight them without linking.
            if (NON_LINKABLE_MENTIONS.has(mention[1].toLowerCase())) {
              return <span className={mentionClass}>{children}</span>;
            }
            return (
              <Link
                href={href as string}
                className={`${mentionClass} hover:underline`}
                onClick={(e) => e.stopPropagation()}
              >
                {children}
              </Link>
            );
          }
          // A page of this app opens here, not in a new tab. (A file such as /help-center.html is not one.)
          if (href && /^\/(?![/\\])(?![^?#]*\.\w+(?:[?#]|$))/.test(href)) {
            return (
              <Link
                href={href}
                className="wrap-break-word font-medium text-brand underline decoration-brand/40 underline-offset-2 transition-colors hover:decoration-brand"
                onClick={(e) => e.stopPropagation()}
              >
                {children}
              </Link>
            );
          }
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="wrap-break-word font-medium text-brand underline decoration-brand/40 underline-offset-2 transition-colors hover:decoration-brand"
            >
              {children}
            </a>
          );
        },
        img({ src, alt, title }) {
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={typeof src === "string" ? src : undefined}
              alt={alt}
              title={title}
              loading="lazy"
              className="my-2 max-h-80 w-auto max-w-full rounded-lg border border-neutral-200 object-contain dark:border-neutral-700"
            />
          );
        },
        table({ children }) {
          return (
            <div className="my-3 w-full overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
              <table className="m-0! w-full min-w-120 border-collapse text-sm">{children}</table>
            </div>
          );
        },
        th({ children }) {
          return (
            <th className="whitespace-nowrap border-b border-neutral-200 bg-zinc-100 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide dark:border-neutral-700 dark:bg-zinc-950">
              {children}
            </th>
          );
        },
        tr({ children }) {
          return <tr className="even:bg-black/2.5 dark:even:bg-white/3">{children}</tr>;
        },
        td({ children }) {
          return (
            <td className="border-b border-neutral-100 px-3 py-2 align-top last:border-b-0 dark:border-neutral-800">
              {children}
            </td>
          );
        },
        blockquote({ children }) {
          return (
            <blockquote className="my-2 rounded-r-lg border-l-4 border-brand/50 bg-black/5 py-1 pl-3 pr-2 text-neutral-600 first:mt-0 last:mb-0 dark:bg-white/5 dark:text-neutral-300 [&>p]:my-1">
              {children}
            </blockquote>
          );
        },
        hr() {
          return <hr className="my-4 border-neutral-200 dark:border-neutral-700" />;
        },
      }}
    >
      {linkMentions(children, mentionUsernames)}
    </MarkdownComponent>
  );
};
