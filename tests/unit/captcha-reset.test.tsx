import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

/**
 * AUTH-2: a Turnstile token is single-use (Supabase spends it on every attempt, even a wrong password). After each
 * submit the bot check must start again, so a retry sends a fresh token instead of the spent one. AUTH-1: the
 * delete-account form carries the check too, since its password re-check is a Supabase sign-in.
 */
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), publicEnv: { ...(await orig<typeof import("@/lib/env")>()).publicEnv, turnstileSiteKey: "site-key" } }));
const failed = (message: string) => async () => ({ ok: false, message, at: Date.now() });
vi.mock("@/server/actions/auth", () => ({
  signInAction: vi.fn(failed("Invalid email or password.")),
  signUpAction: vi.fn(failed("Please choose a stronger password.")),
  resendConfirmationAction: vi.fn(failed("Please wait.")),
  requestPasswordResetAction: vi.fn(failed("Please wait.")),
  updatePasswordAction: vi.fn(failed("x")),
}));
vi.mock("@/server/actions/profile", () => ({
  deleteAccountAction: vi.fn(failed("That password isn't right.")),
  updateProfileAction: vi.fn(),
  withdrawWellnessConsentAction: vi.fn(),
  setAiDataConsentAction: vi.fn(),
  setHealthAiShareAction: vi.fn(),
  setJournalAiShareAction: vi.fn(),
}));

const { CaptchaField } = await import("@/components/auth/captcha-field");
const { SignInForm, SignUpForm, ForgotPasswordForm } = await import("@/components/auth/auth-forms");
const { DeleteAccountForm } = await import("@/components/profile/profile-forms");
const { signInAction, signUpAction, requestPasswordResetAction } = await import("@/server/actions/auth");
const { deleteAccountAction } = await import("@/server/actions/profile");

type Opts = { callback: (t: string) => void };
let widgets: Opts[];
const reset = vi.fn();
beforeEach(() => {
  widgets = [];
  reset.mockClear();
  window.turnstile = {
    render: vi.fn((_el: HTMLElement, opts: Opts) => {
      widgets.push(opts);
      return `w${widgets.length}`;
    }),
    remove: vi.fn(),
    reset,
  } as unknown as Window["turnstile"];
});
afterEach(() => {
  delete window.turnstile;
});

const tokenInput = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[name="captchaToken"]')!;
const solve = (token: string, i = 0) => act(() => widgets[i]!.callback(token));

describe("CaptchaField starts the check again when resetKey changes", () => {
  function Harness() {
    const [n, setN] = useState(0);
    return (
      <form>
        <CaptchaField resetKey={n} />
        <button type="button" onClick={() => setN((x) => x + 1)}>
          submitted
        </button>
      </form>
    );
  }

  it("clears the spent token and resets the widget", async () => {
    const { container } = render(<Harness />);
    solve("tok-1");
    expect(tokenInput(container)).toHaveValue("tok-1");
    fireEvent.click(screen.getByRole("button", { name: "submitted" }));
    expect(tokenInput(container)).toHaveValue("");
    expect(reset).toHaveBeenCalledWith("w1");
    // The re-run check hands over a fresh token.
    solve("tok-2");
    expect(tokenInput(container)).toHaveValue("tok-2");
  });

  it("does nothing on the first render", () => {
    render(<Harness />);
    expect(reset).not.toHaveBeenCalled();
  });
});

describe("every form with the check resets it after a failed attempt", () => {
  const cases: [string, () => React.ReactElement, string, Mock][] = [
    ["sign-in", () => <SignInForm />, "Sign in", vi.mocked(signInAction)],
    ["sign-up", () => <SignUpForm />, "Create account", vi.mocked(signUpAction)],
    ["forgot password", () => <ForgotPasswordForm />, "Send reset link", vi.mocked(requestPasswordResetAction)],
    ["delete account", () => <DeleteAccountForm />, "Delete my account", vi.mocked(deleteAccountAction)],
  ];
  it.each(cases)("%s", async (_name, ui, button, submitted) => {
    submitted.mockClear();
    const { container } = render(ui());
    expect(screen.getByTestId("captcha")).toBeInTheDocument();
    solve("tok-1");
    expect(tokenInput(container)).toHaveValue("tok-1");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: button }));
    });
    // The (failed) attempt went out with the solved token…
    await vi.waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
    expect((submitted.mock.calls[0]![1] as FormData).get("captchaToken")).toBe("tok-1");
    // …so it is spent: the check starts again and the form no longer carries it.
    await vi.waitFor(() => expect(reset).toHaveBeenCalledWith("w1"));
    expect(tokenInput(container)).toHaveValue("");
  });
});
