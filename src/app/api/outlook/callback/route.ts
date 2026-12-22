import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { getSession } from "@/lib/auth/session";
import { publicOrigin } from "@/lib/google/origin";
import { callback, connectOutlook } from "@/lib/outlook/account";
import { loadSettings } from "@/lib/settings-data";

export async function GET(request: NextRequest) {
  const origin = publicOrigin(request);
  const back = (result: string) => {
    const response = NextResponse.redirect(new URL(result === "mail" ? "/inbox" : `/settings?section=outlook&result=${result}`, origin));
    response.cookies.set("dossier_outlook", "", { path: callback, maxAge: 0 });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  if (!(await getSession())) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const [state, verifier, fingerprint, mode] = request.cookies.get("dossier_outlook")?.value.split(".") ?? [];
  const { outlookClientEnc } = await loadSettings();
  if (!state || state !== params.get("state") || !verifier || !outlookClientEnc ||
      createHash("sha256").update(outlookClientEnc).digest("base64url") !== fingerprint) return back("expired");
  const code = params.get("code");
  if (params.get("error") || !code) return back("denied");
  try {
    await connectOutlook(code, verifier, origin + callback, outlookClientEnc, mode === "mail");
    return back(mode === "mail" ? "mail" : "connected");
  } catch {
    // Do not log callback parameters, token responses or client credentials.
    return back("failed");
  }
}
