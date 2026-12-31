import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { FormData } from "../components/pg/FormProps";
import { ThunkAction, Action } from "@reduxjs/toolkit";
import { RootState } from "./store";
import { isValidPassword, PASSWORD_RULE_MESSAGE } from "../lib/passwordPolicy";

// Define AppThunk type
export type AppThunk<ReturnType = void> = ThunkAction<
  ReturnType,
  RootState,
  unknown,
  Action<string>
>;

const initialFormData: FormData = {
  accountType: "human",
  firstname: "",
  lastname: "",
  email: "",
  displayPicture: "",
  username: "",
  password: "",
  confirmPassword: "",
  file: null,
};

const signupSlice = createSlice({
  name: "signups",
  initialState: {
    formData: initialFormData,
    loading: false,
    success: false,
    error: false,
    error1: null as string | null,
    errors: {
      accountType: "",
      firstname: "",
      lastname: "",
      email: "",
      displayPicture: "",
      username: "",
      password: "",
      confirmPassword: "",
      file: "",
    },
    currentStep: 0,
  },
  reducers: {
    setFormData: (state, action: PayloadAction<Partial<FormData>>) => {
      state.formData = { ...state.formData, ...action.payload };
    },
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    setSuccess: (state, action: PayloadAction<boolean>) => {
      state.success = action.payload;
    },
    setError: (state, action: PayloadAction<boolean>) => {
      state.error = action.payload;
    },
    setError1: (state, action: PayloadAction<string | null>) => {
      state.error1 = action.payload;
    },
    setErrors: (state, action: PayloadAction<Partial<Record<keyof FormData, string>>>) => {
      state.errors = { ...state.errors, ...action.payload };
    },
    setCurrentStep: (state, action: PayloadAction<number>) => {
      state.currentStep = action.payload;
    },
  },
});

export const {
  setFormData,
  setLoading,
  setSuccess,
  setError,
  setError1,
  setErrors,
  setCurrentStep,
} = signupSlice.actions;

// Thunk action creators
export const handleValidation =
  (page: number): AppThunk<Promise<boolean>> =>
  async (dispatch, getState) => {
    const { formData } = getState().signups;
    let valid = true;
    const newErrors: Partial<Record<keyof FormData, string>> = {};

    if (page === 0 || page === 1 || page === 2) {
      const organization = formData.accountType === "organization";
      if (!formData.firstname.trim()) {
        newErrors.firstname = organization ? "Organization name is required" : "Firstname is required";
        valid = false;
      }
      if (!organization && !formData.lastname) {
        newErrors.lastname = "Lastname is required";
        valid = false;
      }
    }
    if (page === 1 || page === 2) {
      if (!formData.email) {
        newErrors.email = "Email is required";
        valid = false;
      } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
        newErrors.email = "Email is invalid";
        valid = false;
      }
      if (!formData.username) {
        newErrors.username = "Username is required";
        valid = false;
      }
    }
    if (page === 2) {
      if (!formData.password) {
        newErrors.password = "Password is required";
        valid = false;
      } else if (!isValidPassword(formData.password)) {
        newErrors.password = PASSWORD_RULE_MESSAGE;
        valid = false;
      }
    }

    dispatch(setError(!valid));
    dispatch(setErrors(newErrors));
    return valid;
  };

export const handleNext =
  (step: number): AppThunk =>
  async (dispatch, getState) => {
    const { currentStep } = getState().signups;
    const isValid = await dispatch(handleValidation(currentStep));
    if (isValid) {
      dispatch(setCurrentStep(step));
    }
  };

export const handlePrevious =
  (step: number): AppThunk =>
  (dispatch, getState) => {
    const { currentStep } = getState().signups;
    if (currentStep) {
      dispatch(setCurrentStep(step));
    }
  };

export const updateFormData =
  (data: Partial<FormData>): AppThunk =>
  (dispatch) => {
    dispatch(setFormData(data));
  };

export default signupSlice.reducer;
