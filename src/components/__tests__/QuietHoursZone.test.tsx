import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import NotificationPreferencesCard from "../NotificationPreferencesCard";
import { loadCallAlerts } from "@/lib/call/callAlerts";

const prefs = (dnd: object) => ({
  messages: true, mentions: true, follows: true, calls: true, hideMessagePreview: false,
  dnd: { enabled: false, start: "22:00", end: "08:00", timezone: "UTC", ...dnd },
});
let loaded: { preferences: ReturnType<typeof prefs>; timezoneChosen: boolean };
let puts: { dnd: Record<string, unknown> }[];

beforeEach(() => {
  puts = [];
  jest.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "Africa/Lagos" } as never);
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const patch = JSON.parse(String(init.body));
      puts.push(patch);
      loaded = { preferences: prefs({ ...loaded.preferences.dnd, ...patch.dnd }), timezoneChosen: true };
    }
    return { ok: true, json: async () => loaded };
  }) as never;
});
afterEach(() => jest.restoreAllMocks());
const zone = () => screen.findByLabelText("Time zone") as Promise<HTMLSelectElement>;

it("turns quiet hours on in this device's time zone", async () => {
  loaded = { preferences: prefs({}), timezoneChosen: false };
  render(<NotificationPreferencesCard />);
  fireEvent.click(await screen.findByRole("switch", { name: "Toggle quiet hours" }));
  await waitFor(() => expect(puts).toEqual([{ dnd: { enabled: true, timezone: "Africa/Lagos" } }]));
  expect((await zone()).value).toBe("Africa/Lagos");
});

it("repairs quiet hours that are already on without a time zone", async () => {
  loaded = { preferences: prefs({ enabled: true }), timezoneChosen: false };
  await loadCallAlerts(); // runs when the app connects, no visit to settings needed
  expect(puts).toEqual([{ dnd: { timezone: "Africa/Lagos" } }]);
});

it("never replaces a time zone someone picked, and shows UTC as UTC", async () => {
  loaded = { preferences: prefs({ enabled: true }), timezoneChosen: true };
  await loadCallAlerts();
  render(<NotificationPreferencesCard />);
  expect((await zone()).value).toBe("UTC");
  expect(puts).toEqual([]);
});
