import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import NotificationSettingsPage from "@/app/notifications/settings/page";

const mockNavigate = jest.fn();
jest.mock("@/hooks/useNavigateWithHistory", () => ({
  useNavigateWithHistory: () => mockNavigate,
}));
jest.mock("@/components/PushNotificationSettings", () => ({
  __esModule: true,
  default: () => <section aria-label="push settings" />,
}));
jest.mock("@/components/NotificationPreferencesCard", () => ({
  __esModule: true,
  default: () => <section aria-label="preference settings" />,
}));

describe("Notification settings page", () => {
  it("is a page of its own with the push and preference settings on it", () => {
    render(<NotificationSettingsPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Notification settings" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "push settings" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "preference settings" })).toBeInTheDocument();
  });

  it("goes back, to the notifications list when there is nowhere to go back to", async () => {
    render(<NotificationSettingsPage />);
    await userEvent.click(screen.getByRole("button", { name: "Go back" }));

    expect(mockNavigate).toHaveBeenCalledWith("/notifications");
  });
});
