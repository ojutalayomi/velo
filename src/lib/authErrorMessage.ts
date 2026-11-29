/** What to tell a person who lands on the error page, by the code NextAuth (or our own redirect) put in the URL. */
export function authErrorMessage(code: string | null): string {
  switch (code) {
    case "AccessDenied":
      return "We couldn't sign you in with that account. Google has to confirm your email address first. Verify it with Google, or sign in with your email and password.";
    case "DatabaseError":
      return "Something went wrong on our side while signing you in. Please try again.";
    case null:
    case "":
      return "Something went wrong while signing you in. Please try again.";
    default:
      return "We couldn't sign you in. Please try again, or use your email and password.";
  }
}
