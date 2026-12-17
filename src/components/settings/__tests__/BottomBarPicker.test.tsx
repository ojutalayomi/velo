import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import BottomBarPicker from "@/components/settings/BottomBarPicker";
import { readBottomBarPrefs } from "@/lib/bottomBarStore";
import userReducer from "@/redux/userSlice";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const renderPicker = () =>
  render(
    <Provider store={configureStore({ reducer: { user: userReducer } })}>
      <BottomBarPicker open onOpenChange={jest.fn()} />
    </Provider>
  );

describe("BottomBarPicker", () => {
  beforeEach(() => localStorage.clear());

  it("picks a style and remembers it on this device when signed out", () => {
    renderPicker();
    expect(screen.getByLabelText("Bottom bar: Classic").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByLabelText("Bottom bar: Pill"));
    expect(readBottomBarPrefs().style).toBe("pill");
    expect(screen.getByLabelText("Bottom bar: Pill").getAttribute("aria-checked")).toBe("true");
  });

  it("toggles labels, except for pill which always names the active tab", () => {
    renderPicker();
    fireEvent.click(screen.getByRole("switch", { name: "Show labels" }));
    expect(readBottomBarPrefs().labels).toBe(true);
    fireEvent.click(screen.getByLabelText("Bottom bar: Pill"));
    expect(screen.getByRole("switch", { name: "Show labels" }).hasAttribute("disabled")).toBe(true);
  });
});
