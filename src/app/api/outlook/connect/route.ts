import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { pkcePair } from "@/lib/google/oauth";
import { publicOrigin } from "@/lib/google/origin";
import { authority, callback, clientFrom, clientSchema, saveClient, outlookScope } from "@/lib/outlook/account";
import { route } from "@/lib/route";
import { loadSettings, saveSettings } from "@/lib/settings-data";

export const POST = route(async (request) => {
  const data = await request.formData();
  const back = new URL("/settings?section=outlook", publicOrigin(request));
  if (data.get("action") === "disconnect") {
    await saveSettings({ outlookAccountEnc: null, outlookClientEnc: null });
    back.searchParams.set("result", "disconnected");
  } else {
    const client = clientSchema.safeParse({ id: data.get("clientId"), secret: data.get("secret") });
    if (!client.success) back.searchParams.set("result", "invalid");
    else {
      await saveClient(client.data);
      back.searchParams.set("result", "saved");
    }
  }
  return NextResponse.redirect(back, 303);
});

export const GET = route(async (request) => {
  const origin = publicOrigin(request);
  const { outlookClientEnc, outlookAccountEnc } = await loadSettings();
  const mail = Boolean(outlookAccountEnc && request.nextUrl.searchParams.get("mail") === "read");
  if (!outlookClientEnc) return NextResponse.redirect(new URL("/settings?section=outlook&result=invalid", origin));
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(32).toString("base64url");
  const url = new URL(`${authority}/authorize`);
  url.search = new URLSearchParams({
    client_id: clientFrom(outlookClientEnc).id,
    redirect_uri: origin + callback,
    response_type: "code",
    scope: outlookScope(mail),
    state,
    prompt: mail ? "consent" : "select_account",
    code_challenge_method: "S256",
    code_challenge: challenge,
  }).toString();
  const response = NextResponse.redirect(url);
  const fingerprint = createHash("sha256").update(outlookClientEnc).digest("base64url");
  response.cookies.set("dossier_outlook", `${state}.${verifier}.${fingerprint}.${mail ? "mail" : "calendar"}`, {
    httpOnly: true, sameSite: "lax", path: callback, maxAge: 600, secure: origin.startsWith("https:"),
  });
  return response;
});
