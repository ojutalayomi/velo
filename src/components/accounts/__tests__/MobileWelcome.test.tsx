import { render, screen } from "@testing-library/react";

import { MobileWelcome } from "../MobileWelcome";

jest.mock("next-auth/react", () => ({ signIn: jest.fn() }));

describe("MobileWelcome", () => {
  it("offers create account and log in with the given links, plus the terms", () => {
    render(<MobileWelcome loginHref="/accounts/login?step=login&backto=%2Fchats" signupHref="/accounts/signup?backto=%2Fchats" />);
    expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/accounts/signup?backto=%2Fchats");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/accounts/login?step=login&backto=%2Fchats");
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms of service" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
  });
});
