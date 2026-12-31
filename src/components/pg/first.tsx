"use client";
import { Building2, User } from "lucide-react";
import React from "react";

import { FormData } from "./FormProps";
import { cn } from "../../lib/utils";
import { useAppDispatch, useAppSelector } from "../../redux/hooks";
import { setErrors, handleNext, updateFormData } from "../../redux/signupSlice";
import { RootState } from "../../redux/store";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const KINDS = [
  { value: "human", label: "Person", Icon: User },
  { value: "organization", label: "Organization", Icon: Building2 },
] as const;

const First: React.FC = () => {
  const dispatch = useAppDispatch();
  const { formData, errors } = useAppSelector((state: RootState) => state.signups);
  const organization = formData.accountType === "organization";

  const onKindChange = (accountType: FormData["accountType"]) => {
    dispatch(updateFormData({ accountType }));
    dispatch(setErrors({ firstname: "", lastname: "" }));
  };

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    dispatch(updateFormData({ [name]: value }));
    if (value) dispatch(setErrors({ [name]: "" }));
  };

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Who is this account for?</legend>
        <div className="grid grid-cols-2 gap-2">
          {KINDS.map(({ value, label, Icon }) => (
            <label
              key={value}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                formData.accountType === value
                  ? "border-brand bg-brand/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-brand/50"
              )}
            >
              <input
                type="radio"
                name="accountType"
                value={value}
                checked={formData.accountType === value}
                onChange={() => onKindChange(value)}
                className="sr-only"
              />
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col justify-between gap-2">
        <Input
          className="font-semibold"
          type="text"
          id="firstname"
          name="firstname"
          value={formData.firstname}
          onChange={onInputChange}
          placeholder={organization ? "Organization name" : "Firstname"}
          aria-label={organization ? "Organization name" : "Firstname"}
          autoComplete={organization ? "organization" : "given-name"}
          maxLength={100}
          required
        />
        {errors.firstname && <div className="warning">{errors.firstname}</div>}
      </div>
      {organization ? (
        <p className="text-xs text-muted-foreground">
          For a business, school, charity or other group. You can apply for a verified badge once your account is ready.
        </p>
      ) : (
        <div className="flex flex-col justify-between gap-2">
          <Input
            className="font-semibold"
            type="text"
            id="lastname"
            name="lastname"
            value={formData.lastname}
            onChange={onInputChange}
            placeholder="Lastname"
            aria-label="Lastname"
            autoComplete="family-name"
            maxLength={100}
            required
          />
          {errors.lastname && <div className="warning">{errors.lastname}</div>}
        </div>
      )}
      <Button
        type="button"
        className="w-full bg-brand text-white p-2 rounded-lg shadow-sm font-semibold"
        onClick={() => dispatch(handleNext(1))}
        disabled={!formData.firstname.trim() || (!organization && !formData.lastname)}
      >
        Next
        <div className="loader"></div>
      </Button>
    </div>
  );
};

export default First;
