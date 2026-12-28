import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";

import PeoplePicker from "@/components/call/PeoplePicker";

const dm = (id: string, name: string, timestamp: string, over = {}) => ({
  id: `chat-${id}`, type: "DM", name, participants: ["me", id], displayPicture: "", timestamp, ...over,
});
const conversations = [
  dm("a", "Ada", "2026-01-01"),
  dm("b", "Bola", "2026-01-03"),
  dm("c", "Chidi", "2026-01-02"),
  dm("bot", "Helper", "2026-01-04", { isBot: true }),
  { ...dm("g", "Team", "2026-01-05"), type: "Group" },
  { ...dm("x", "Me", "2026-01-05"), participants: ["me"] },
];

const show = (max: number, exclude: string[] = []) => {
  const store = configureStore({
    reducer: { chat: () => ({ conversations }), user: () => ({ userdata: { _id: "me" } }) },
  });
  const onPick = jest.fn();
  render(
    <Provider store={store}>
      <PeoplePicker max={max} exclude={exclude} actions={(p) => <button onClick={() => onPick(p.map((x) => x.id))}>Go</button>} />
    </Provider>
  );
  return onPick;
};
const names = () => screen.getAllByRole("checkbox").map((el) => el.textContent?.replace(/^[A-Z]{2}/, ""));

it("lists people from one-to-one chats, latest first, without bots, groups or yourself", () => {
  show(5);
  expect(names()).toEqual(["Bola", "Chidi", "Ada"]);
});

it("stops at the most that fit, and keeps picks through a search", () => {
  const onPick = show(2);
  fireEvent.click(screen.getByRole("checkbox", { name: /Ada/ }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "chi" } });
  expect(names()).toEqual(["Chidi"]);
  fireEvent.click(screen.getByRole("checkbox", { name: /Chidi/ }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  expect((screen.getByRole("checkbox", { name: /Bola/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Go"));
  expect(onPick).toHaveBeenCalledWith(["c", "a"]);
});

it("leaves out people already in the call", () => {
  show(3, ["b"]);
  expect(names()).toEqual(["Chidi", "Ada"]);
});
