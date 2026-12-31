import type { SignupAccountType } from "@/lib/signupRules";

export interface FormData {
  accountType: SignupAccountType;
  /** For an organization, its whole name; `lastname` is not used then. */
  firstname: string;
  lastname: string;
  email: string;
  displayPicture: string;
  username: string;
  password: string;
  confirmPassword: string;
  file: File | null;
}

export interface FormProps {
  formData: FormData;
  errors: FormData;
  onInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onPrevious: () => void;
  onNext: () => void;
}
