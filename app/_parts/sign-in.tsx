"use client";
import { ClerkProvider, SignOutButton, useAuth, useClerk, useUser } from "@clerk/react";
import { type RefObject, useEffect } from "react";
import { ApiProblem, type GetToken } from "@/web/api";
import { CLERK_PUBLISHABLE_KEY } from "@/web/clerk";

/** The colours and corners of the rest of the site. */
const LOOK = {
  variables: {
    colorPrimary: "#ffd23f",
    colorPrimaryForeground: "#17130a",
    colorBackground: "#14130e",
    colorForeground: "#f5f3ec",
    colorMutedForeground: "#aaaca6",
    colorNeutral: "#ffffff",
    colorInput: "#22201a",
    colorInputForeground: "#f5f3ec",
    borderRadius: "12px",
  },
};

interface SignInProps {
  /** Filled while the visitor is signed in, so the form can prove who approves. */
  token: RefObject<GetToken | null>;
}

function Status({ token }: SignInProps) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  useEffect(() => {
    token.current = isSignedIn
      ? async () => {
          const proof = await getToken();
          if (proof) return proof;
          throw new ApiProblem("Your sign-in has expired. Sign in again, or sign out and approve without it.", 401);
        }
      : null;
  }, [token, isSignedIn, getToken]);

  if (!isLoaded) return null;
  if (!isSignedIn)
    return (
      <p>
        <button type="button" className="link" onClick={() => clerk.openSignIn({ withSignUp: true })}>
          Sign in to add your verified email
        </button>{" "}
        <span className="quiet">Optional</span>
      </p>
    );
  return (
    <p>
      Your approval will show {user?.primaryEmailAddress?.emailAddress}.{" "}
      <SignOutButton redirectUrl={window.location.href}>
        <button type="button" className="link">
          Sign out
        </button>
      </SignOutButton>
    </p>
  );
}

export default function SignIn(props: SignInProps) {
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} appearance={LOOK}>
      <Status {...props} />
    </ClerkProvider>
  );
}
