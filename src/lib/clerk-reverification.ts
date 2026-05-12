// Thin wrapper around Clerk's experimental session step-up API
// (`session.__experimental_*Verification`). The API ships under the
// `__experimental_` prefix in current @clerk/clerk-react 5.x bundles and is
// expected to stabilize as `session.startVerification` / `useReverification`
// in a future @clerk/nextjs major. Keeping a single seam here lets us migrate
// without touching callers.
//
// TODO(clerk-upgrade): when @clerk/nextjs is bumped to a version exposing
// `useReverification`, drop this file in favor of that hook.

type ExperimentalVerificationResult = {
  status?: string;
  supportedFirstFactors?: Array<{
    strategy: string;
    emailAddressId?: string;
  }> | null;
};

type StartVerificationFn = (params: {
  level: "firstFactor";
}) => Promise<ExperimentalVerificationResult>;

type PrepareFirstFactorFn = (params: {
  strategy: "email_code";
  emailAddressId: string;
}) => Promise<ExperimentalVerificationResult>;

type AttemptFirstFactorFn = (params: {
  strategy: "email_code";
  code: string;
}) => Promise<ExperimentalVerificationResult>;

type ExperimentalSessionShape = {
  __experimental_startVerification?: StartVerificationFn;
  __experimental_prepareFirstFactorVerification?: PrepareFirstFactorFn;
  __experimental_attemptFirstFactorVerification?: AttemptFirstFactorFn;
};

function asExperimental(session: unknown): ExperimentalSessionShape {
  return session as ExperimentalSessionShape;
}

function requireFn<T>(fn: T | undefined, label: string): T {
  if (typeof fn !== "function") {
    throw new Error(
      `Clerk session reverification API missing: ${label}. The installed @clerk/nextjs version may no longer expose the experimental step-up API.`
    );
  }
  return fn;
}

// Starts a first-factor reverification challenge and returns the
// emailAddressId of the email_code factor that should be used for prepare/
// attempt calls. Throws if Clerk does not return an email_code factor or
// the experimental API is missing.
export async function startEmailCodeReverification(
  session: unknown,
  preferredEmailAddressId?: string | null
): Promise<{ emailAddressId: string }> {
  const exp = asExperimental(session);
  const start = requireFn(
    exp.__experimental_startVerification,
    "__experimental_startVerification"
  );
  const verification = await start({ level: "firstFactor" });
  const factors = verification.supportedFirstFactors ?? [];
  const emailFactors: Array<{
    strategy: "email_code";
    emailAddressId: string;
  }> = [];
  for (const factor of factors) {
    if (
      factor.strategy === "email_code" &&
      typeof factor.emailAddressId === "string"
    ) {
      emailFactors.push({
        strategy: "email_code",
        emailAddressId: factor.emailAddressId,
      });
    }
  }
  if (emailFactors.length === 0) {
    throw new Error("No email_code factor available for reverification");
  }
  // For an irreversible delete flow we must verify the email actually shown
  // to the user. If the caller specified a preferred address and Clerk did
  // not return a matching factor, refuse rather than silently fall back to a
  // secondary email factor (the UI would display one address while the OTP
  // went to another).
  if (preferredEmailAddressId) {
    const matched = emailFactors.find(
      f => f.emailAddressId === preferredEmailAddressId
    );
    if (!matched) {
      throw new Error(
        "Preferred email_code factor not found in supportedFirstFactors"
      );
    }
    return { emailAddressId: matched.emailAddressId };
  }
  return { emailAddressId: emailFactors[0].emailAddressId };
}

export async function prepareEmailCodeReverification(
  session: unknown,
  emailAddressId: string
): Promise<void> {
  const exp = asExperimental(session);
  const prepare = requireFn(
    exp.__experimental_prepareFirstFactorVerification,
    "__experimental_prepareFirstFactorVerification"
  );
  await prepare({ strategy: "email_code", emailAddressId });
}

export async function attemptEmailCodeReverification(
  session: unknown,
  code: string
): Promise<{ complete: boolean }> {
  const exp = asExperimental(session);
  const attempt = requireFn(
    exp.__experimental_attemptFirstFactorVerification,
    "__experimental_attemptFirstFactorVerification"
  );
  const result = await attempt({ strategy: "email_code", code });
  return { complete: result.status === "complete" };
}
