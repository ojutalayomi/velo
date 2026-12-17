import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import Bottombar from "@/components/Bottombar";
import { writeBottomBarPrefs } from "@/lib/bottomBarStore";
import chatReducer from "@/redux/chatSlice";
import notificationReducer from "@/redux/notificationSlice";
import userReducer from "@/redux/userSlice";

const push = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/explore",
}));
jest.mock("@/app/providers/UserProvider", () => ({
  useUser: () => ({
    loading: false,
    userdata: { _id: "", username: "ada", firstname: "Ada", lastname: "L", displayPicture: "" },
  }),
}));

function renderBar(activeRoute = "explore") {
  const store = configureStore({
    reducer: { chat: chatReducer, notifications: notificationReducer, user: userReducer },
  });
  return render(
    <Provider store={store}>
      <Bottombar
        activeRoute={activeRoute}
        isMoreShown={false}
        setActiveRoute={jest.fn()}
        setLoad={jest.fn()}
        setMoreStatus={jest.fn()}
      />
    </Provider>
  );
}

describe("Bottombar", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
  });

  it("is the classic icon-only bar by default, and the compose button is where it was", () => {
    const { container } = renderBar();
    expect(container.querySelector("[data-bottombar-style]")?.getAttribute("data-bottombar-style")).toBe("classic");
    expect(container.querySelector("[data-bottombar-highlight]")).toBeNull();
    expect(screen.queryByText("Home")).toBeNull();
    const compose = screen.getByLabelText("Compose post");
    expect(compose.className).toContain("fixed bottom-20 right-4");
    expect(screen.getByLabelText("Explore").getAttribute("aria-current")).toBe("page");
  });

  it("shows a name under every icon when labels are on", () => {
    writeBottomBarPrefs({ style: "classic", labels: true });
    renderBar();
    ["Home", "Explore", "Alerts", "Chats", "Me"].forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
  });

  it("pill names only the active tab and its highlight follows it", () => {
    writeBottomBarPrefs({ style: "pill", labels: true });
    const { container } = renderBar("home");
    expect(screen.queryByText("Explore")).toBeNull();
    expect(screen.getAllByText("Home").length).toBeGreaterThan(0);
    const left = () => (container.querySelector("[data-bottombar-highlight]") as HTMLElement).style.left;
    expect(left()).toBe("0%");
    fireEvent.click(screen.getByLabelText("Chats"));
    expect(push).toHaveBeenCalledWith("/chats");
  });

  it("floating and indicator render their highlight and keep compose in place", () => {
    for (const style of ["floating", "indicator"] as const) {
      writeBottomBarPrefs({ style, labels: false });
      const { container, unmount } = renderBar("chats");
      const hl = container.querySelector("[data-bottombar-highlight]") as HTMLElement;
      expect(hl).not.toBeNull();
      expect(hl.style.left).toBe("60%");
      expect(screen.getByLabelText("Compose post").className).toContain("fixed bottom-20 right-4");
      unmount();
    }
  });
});
