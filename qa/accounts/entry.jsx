import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import Login from "@/components/Login";
import { AccountsWelcome } from "@/components/accounts/AccountsWelcome";
import ForgotPassword from "@/components/ForgotPassword";
import { SplashIntro } from "@/components/SplashIntro";

function App() {
  const [, setN] = useState(0);
  window.__rerender = () => setN((n) => n + 1);
  const page = new URLSearchParams(location.search).get("page");
  return (
    <>
      <SplashIntro />
      <main className="flex flex-1 flex-col items-center bg-background px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] sm:justify-center sm:p-6 dark:bg-zinc-950/30" style={{ minHeight: "100dvh", display: "flex" }}>
        {page === "forgot" ? <ForgotPassword /> : location.pathname.startsWith("/accounts/login") ? <Login /> : <AccountsWelcome />}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
