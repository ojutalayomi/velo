import { authErrorMessage } from "../authErrorMessage";

it("explains a refused Google sign-in, and never prints a raw code", () => {
  expect(authErrorMessage("AccessDenied")).toMatch(/Google has to confirm your email/);
  for (const code of ["AccessDenied", "DatabaseError", "Whatever<script>", null, ""]) {
    expect(authErrorMessage(code)).not.toContain("Whatever");
    expect(authErrorMessage(code).length).toBeGreaterThan(10);
  }
});
