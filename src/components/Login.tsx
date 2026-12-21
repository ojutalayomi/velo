"use client";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import "./fontAwesomeLibrary";

import { accountLinks } from "@/lib/accountLinks";
import { resetForSignIn } from "@/lib/signInReset";
import type { UserData } from "@/lib/types/user";
import { useAppDispatch } from "@/redux/hooks";
import { setSuccess } from "@/redux/signupSlice";
import { setUserData } from "@/redux/userSlice";

import Wrapper from "./AccountComponentWrapper";
import SignInComponent, { needsTwoFactor } from "./SignInController";
import { TwoFactorStep } from "./accounts/TwoFactorStep";
import { PasskeyButton } from "./passkey";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface FormData {
  UsernameOrEmail: string;
  password: string;
}

const initialFormData: FormData = {
  UsernameOrEmail: "",
  password: "",
};

const Login: React.FC = () => {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const searchParams = useSearchParams();
  const backTo = searchParams?.get("backto");
  const links = accountLinks(backTo);
  const [formData, setFormData] = useState<FormData>(initialFormData);
  const [isEye, setIsEye] = useState(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [errors, setErrors] = useState<FormData>(initialFormData);
  const [error, setError] = useState<string | null>(null);
  const [loginSuccess, setLoginSuccess] = useState<boolean>(false);
  // Set when the password was right and the account asks for a two-factor code before it signs in.
  const [challenge, setChallenge] = useState<string | null>(null);

  const finishSignIn = async (user: UserData) => {
    await resetForSignIn(); // before the chats load, so they are not built from the last session's leftovers
    dispatch(setUserData(user));
    setLoginSuccess(true);
    dispatch(setSuccess(true));
    router.push(backTo || "/home");
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((prevData) => ({
      ...prevData,
      [name]: value,
    }));
  };

  const onInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    const newErrors: FormData = { UsernameOrEmail: "", password: "" };
    if (name === "UsernameOrEmail") {
      if (value.length > 0) newErrors.UsernameOrEmail = "";
    } else if (name === "password") {
      if (value.length > 0) newErrors.password = "";
    }
    setErrors(newErrors);
    // console.log(value)
  };

  const handleValidation = (values: FormData) => {
    let valid = true;
    const newErrors: FormData = { ...initialFormData };

    if (!values.UsernameOrEmail.trim()) {
      newErrors.UsernameOrEmail = "Username or Email is required";
      valid = false;
    }

    if (!values.password) {
      newErrors.password = "Password is required";
      valid = false;
    }

    setErrors(newErrors);
    // console.log(newErrors)
    return valid;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    // Read the fields from the form itself: a password manager or browser autofill can fill them
    // without React's onChange firing, which would leave the state empty.
    const fields = new window.FormData(e.currentTarget as HTMLFormElement);
    const values: FormData = {
      UsernameOrEmail: String(fields.get("UsernameOrEmail") ?? formData.UsernameOrEmail),
      password: String(fields.get("password") ?? formData.password),
    };
    if (!handleValidation(values)) {
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await SignInComponent(values);
      if (needsTwoFactor(result)) {
        setChallenge(result.challenge);
        return;
      }
      await finishSignIn(result);
    } catch (error: any) {
      setError(error?.message || "Couldn't sign you in. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Wrapper
      backHref={links.welcome}
      // The code step is not a place to start a Google sign-in.
      auth={challenge ? undefined : "Sign in"}
      header={
        challenge ? (
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-bold tracking-tight">Two-factor authentication</h1>
            <p className="text-sm text-muted-foreground">One more step to sign in.</p>
          </div>
        ) : (
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-bold tracking-tight">Welcome back</h1>
          <p className="text-sm text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link className="font-medium text-brand transition-colors hover:underline" href={links.signup}>
              Sign up
            </Link>
          </p>
        </div>
        )
      }
      body={
        challenge ? (
          <TwoFactorStep
            challenge={challenge}
            onDone={finishSignIn}
            onBack={(message) => {
              setChallenge(null);
              setError(message ?? null);
            }}
          />
        ) : (
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <div className="flex flex-col gap-1.5">
            {/*<label className="text-sm font-medium">Username or Email</label>*/}
            <Input
              className="input1 font-semibold"
              type="text"
              name="UsernameOrEmail"
              onInput={onInput}
              id="text"
              value={formData.UsernameOrEmail}
              onChange={handleInputChange}
              placeholder="Username Or Email"
              required
            />
            {errors.UsernameOrEmail && <div className="warning">{errors.UsernameOrEmail}</div>}
          </div>
          <div className="flex flex-col gap-1.5">
            {/*<label className="text-sm font-medium">Password</label>*/}
            <div className="relative">
              <Input
                className="font-semibold"
                type={isEye ? "password" : "text"}
                name="password"
                onInput={onInput}
                id="password"
                value={formData.password}
                onChange={handleInputChange}
                placeholder="Password"
                required
              />
              <FontAwesomeIcon
                onClick={() => setIsEye(!isEye)}
                icon={isEye ? "eye-slash" : "eye"}
                className="icon-eye absolute right-4 top-1/2 -translate-y-1/2 transform text-gray-400"
              />
            </div>
            {errors.password && <div className="warning">{errors.password}</div>}
          </div>
          <div className="flex justify-end">
            <Link
              className="text-xs text-muted-foreground transition-colors hover:text-brand"
              href="/accounts/forgot-password"
            >
              Forgot password?
            </Link>
          </div>
          {error && (
            <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {error}
            </div>
          )}
          <Button
            type="submit"
            className="h-10 w-full bg-brand font-semibold text-white shadow-xs transition-all hover:bg-brand/90 active:scale-[0.98]"
            disabled={loading}
          >
            {loading ? (
              <div className="loader show" />
            ) : loginSuccess ? (
              <span>Success!</span>
            ) : (
              <span>Continue</span>
            )}
          </Button>

          <div className="flex items-center gap-3">
            <hr className="flex-1 border-border/50" />
            <span className="text-xs uppercase text-muted-foreground">Or</span>
            <hr className="flex-1 border-border/50" />
          </div>

          <PasskeyButton
            username={formData.UsernameOrEmail || undefined}
            onSuccess={async (user) => {
              await resetForSignIn();
              dispatch(setUserData(user));
              dispatch(setSuccess(true));
              router.push(backTo || "/home");
            }}
            onError={(error) => setError(error)}
            className="w-full"
          />
        </form>
        )
      }
    />
  );
};

export default Login;
