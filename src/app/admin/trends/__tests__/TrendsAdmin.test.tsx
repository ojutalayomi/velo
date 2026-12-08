import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { toast } from "@/lib/toast";

import TrendsAdmin from "../TrendsAdmin";

jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

type Row = { key: string; term: string; reason?: string; hiddenBy: string; hiddenAt: string };
type Item = {
  tag: string;
  kind: "hashtag" | "topic";
  postCount: number;
  authorCount: number;
  key: string;
  hiddenKey: string | null;
};
type Inference = {
  enabled: boolean;
  baselineDays: number;
  baselinePosts: number;
  minDays: number;
  minPosts: number;
};

const velo: Item = { tag: "velo", kind: "hashtag", postCount: 9, authorCount: 7, key: "velo", hiddenKey: null };
const fuel: Item = { tag: "Fuel price", kind: "topic", postCount: 12, authorCount: 8, key: "fuelprice", hiddenKey: null };
const oops: Row = {
  key: "oops",
  term: "oops",
  reason: "abusive",
  hiddenBy: "64f0c0ffee123456",
  hiddenAt: "2026-11-02T11:00:00.000Z",
};
const enabled: Inference = { enabled: true, baselineDays: 7, baselinePosts: 700, minDays: 2, minPosts: 50 };

// A stand-in for /api/admin/trends that remembers what it was asked, like the real one's table.
let trending: Item[];
let hidden: Row[];
let inference: Inference;
let failure: { status: number; message: string } | null;
let calls: { method: string; body?: Record<string, unknown> }[];

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

beforeEach(() => {
  jest.clearAllMocks();
  trending = [velo, fuel];
  hidden = [];
  inference = enabled;
  failure = null;
  calls = [];
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, body });
    if (failure) return reply(failure.status, { message: failure.message });
    if (method === "POST") {
      const key = String(body.term).toLowerCase().replace(/[^a-z0-9]/g, "");
      const already = hidden.some((row) => row.key === key);
      if (!already) {
        hidden = [
          ...hidden,
          { key, term: String(body.term).toLowerCase(), reason: body.reason, hiddenBy: "64f0c0ffee123456", hiddenAt: "2026-11-02T12:00:00.000Z" },
        ];
        trending = trending.map((t) => (t.key === key ? { ...t, hiddenKey: key } : t));
      }
      return reply(already ? 200 : 201, { data: { key, term: body.term, ...(already && { already }) } });
    }
    if (method === "DELETE") {
      hidden = hidden.filter((row) => row.key !== body.key);
      trending = trending.map((t) => (t.hiddenKey === body.key ? { ...t, hiddenKey: null } : t));
      return reply(200, { data: { key: body.key } });
    }
    return reply(200, { data: { trending, hidden, inference, generatedAt: "2026-11-02T12:00:00.000Z" } });
  }) as jest.Mock;
});

async function open() {
  render(<TrendsAdmin />);
  await screen.findByRole("heading", { name: "Trending now" });
}

describe("what an admin sees", () => {
  it("lists hashtags with # and topics as people wrote them, with their counts", async () => {
    await open();
    expect(screen.getByText("#velo")).toBeInTheDocument();
    expect(screen.getByText("Fuel price")).toBeInTheDocument();
    expect(screen.getByText("9 posts · 7 people")).toBeInTheDocument();
    expect(screen.getByText("12 posts · 8 people")).toBeInTheDocument();
    expect(screen.getByText("hashtag")).toBeInTheDocument();
    expect(screen.getByText("topic")).toBeInTheDocument();
  });

  it("says so when nothing is trending or hidden", async () => {
    trending = [];
    await open();
    expect(screen.getByText("Nothing is trending right now.")).toBeInTheDocument();
    expect(screen.getByText("Nothing is hidden.")).toBeInTheDocument();
  });

  it("lists what is hidden, with when, by whom and why", async () => {
    hidden = [oops];
    trending = [velo, { ...velo, tag: "oops", key: "oops", hiddenKey: "oops" }];
    await open();
    expect(screen.getByText(/admin 123456 · abusive/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show again oops" })).toBeInTheDocument();
  });

  it("says plainly when plain-text topics are off, and what they need", async () => {
    inference = { enabled: false, baselineDays: 1, baselinePosts: 10, minDays: 2, minPosts: 50 };
    await open();
    expect(screen.getByRole("note")).toHaveTextContent(
      "at least 2 days and 50 public posts of history before today; there are 1 days and 10 posts. Hashtags still trend."
    );
  });

  it("shows no such note when topics are on", async () => {
    await open();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("says so when the list cannot be loaded", async () => {
    failure = { status: 403, message: "Forbidden" };
    render(<TrendsAdmin />);
    expect(await screen.findByText("Could not load trends.")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Forbidden");
  });
});

describe("hiding", () => {
  it("hides a trending item with one click and shows it as hidden afterwards", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Hide Fuel price" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(calls).toContainEqual({ method: "POST", body: { term: "Fuel price" } });
    expect(await screen.findByRole("button", { name: "Show again Fuel price" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hide Fuel price" })).not.toBeInTheDocument();
    // The one that was not touched can still be hidden.
    expect(screen.getByRole("button", { name: "Hide #velo" })).toBeInTheDocument();
  });

  it("sends a hashtag as its plain tag; the server adds the #", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Hide #velo" }));
    await waitFor(() => expect(calls).toContainEqual({ method: "POST", body: { term: "velo" } }));
  });

  it("hides what is typed, with the reason, then empties the form", async () => {
    await open();
    const submit = screen.getByRole("button", { name: "Hide from Trending" });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Hide a word, phrase or hashtag"), { target: { value: "  #Wahala " } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: " abusive " } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    // The server trims and normalises; the page sends what was typed, minus a padded reason.
    expect(calls).toContainEqual({ method: "POST", body: { term: "  #Wahala ", reason: "abusive" } });
    await waitFor(() => expect(screen.getByLabelText("Hide a word, phrase or hashtag")).toHaveValue(""));
    expect(screen.getByLabelText(/Reason/)).toHaveValue("");
  });

  it("leaves the reason out when there is none", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Hide a word, phrase or hashtag"), { target: { value: "wahala" } });
    fireEvent.click(screen.getByRole("button", { name: "Hide from Trending" }));
    await waitFor(() => expect(calls).toContainEqual({ method: "POST", body: { term: "wahala" } }));
  });

  it("does not send a blank term", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Hide a word, phrase or hashtag"), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Hide from Trending" })).toBeDisabled();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("says when it was already hidden", async () => {
    hidden = [oops];
    await open();
    fireEvent.change(screen.getByLabelText("Hide a word, phrase or hashtag"), { target: { value: "oops" } });
    fireEvent.click(screen.getByRole("button", { name: "Hide from Trending" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Already hidden"));
  });

  it("shows the server's reason when it refuses, and keeps what was typed", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Hide a word, phrase or hashtag"), { target: { value: "wahala" } });
    failure = { status: 409, message: "Too many hidden terms. Show some again first." };
    fireEvent.click(screen.getByRole("button", { name: "Hide from Trending" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Too many hidden terms. Show some again first."));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Hide a word, phrase or hashtag")).toHaveValue("wahala");
    expect(screen.getByRole("button", { name: "Hide from Trending" })).toBeEnabled();
  });
});

describe("showing again", () => {
  it("undoes the hiding from the trending list", async () => {
    hidden = [oops];
    trending = [{ ...velo, tag: "oops", key: "oops", hiddenKey: "oops" }];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Show again #oops" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(calls).toContainEqual({ method: "DELETE", body: { key: "oops" } });
    expect(await screen.findByRole("button", { name: "Hide #oops" })).toBeInTheDocument();
    expect(screen.getByText("Nothing is hidden.")).toBeInTheDocument();
  });

  it("undoes it from the hidden list, even for something that is not trending", async () => {
    hidden = [oops];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Show again oops" }));
    await waitFor(() => expect(calls).toContainEqual({ method: "DELETE", body: { key: "oops" } }));
    expect(await screen.findByText("Nothing is hidden.")).toBeInTheDocument();
  });

  it("names the hidden word when a phrase is hidden because of one of its words", async () => {
    hidden = [{ ...oops, key: "price", term: "price" }];
    trending = [{ ...fuel, hiddenKey: "price" }];
    await open();
    // Undoing must remove "price", not a hidden "fuelprice" that does not exist.
    fireEvent.click(screen.getByRole("button", { name: "Show “price” again" }));
    await waitFor(() => expect(calls).toContainEqual({ method: "DELETE", body: { key: "price" } }));
    expect(await screen.findByRole("button", { name: "Hide Fuel price" })).toBeInTheDocument();
  });

  it("shows the server's reason when it fails", async () => {
    hidden = [oops];
    await open();
    failure = { status: 404, message: "That term is not hidden" };
    fireEvent.click(screen.getByRole("button", { name: "Show again oops" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That term is not hidden"));
    expect(toast.success).not.toHaveBeenCalled();
  });
});
