import { Button, buttonClassName } from "@/components/ui/button";

const notices: Record<string, string> = {
  saved: "Client saved. Now sign in with Microsoft.",
  invalid: "Enter the Application (client) ID and the secret Value, not the secret ID.",
  expired: "The sign-in expired or the client changed. Start again in this browser.",
  denied: "Microsoft did not authorize the calendar. Check the account type and delegated permissions.",
  failed: "Could not connect. Check the secret, redirect URI and calendar permissions. To switch accounts, disconnect first.",
  connected: "Connected to Outlook Calendar.",
  disconnected: "Disconnected. Existing events in Outlook have not been removed.",
};

export function OutlookSection({ configured, connected, mail, redirect, result }: {
  configured: boolean; connected: boolean; mail: boolean; redirect: string; result?: string;
}) {
  const field = "block w-full rounded-control border border-line-control bg-input p-2 text-ink";
  return (
    <section className="flex flex-col items-start gap-4 text-sm">
      <h2 className="text-lg font-semibold">Personal Outlook Calendar</h2>
      {result && Object.hasOwn(notices, result) && <p role="status">{notices[result]}</p>}
      <p>Display your default calendar on the dashboard and sync interview dates both ways. Outlook takes priority over Google Calendar while connected.</p>
      <p>Moving or deleting a linked interview changes the date on both sides. Existing interviews in other calendars stay separate. Other events are read only.</p>
      {configured && (
        <div className="flex flex-wrap items-center gap-3">
          <a className={buttonClassName()} href="/api/outlook/connect">{mail ? "Reconnect calendar only" : connected ? "Reconnect Outlook" : "Sign in with Microsoft"}</a>
          <form method="post" action="/api/outlook/connect">
            <Button type="submit" name="action" value="disconnect" variant="danger-text">{connected ? "Disconnect" : "Forget client"}</Button>
          </form>
        </div>
      )}
      {connected && (
        <>
          <h3 className="font-semibold">Outlook Inbox (optional)</h3>
          <p>Mail.Read allows reading your mailbox. Dossier only displays Inbox messages, without saving them, sending them to AI or marking them read.</p>
          <a className={buttonClassName("secondary")} href={mail ? "/inbox" : "/api/outlook/connect?mail=read"}>
            {mail ? "Open Outlook Inbox" : "Allow read-only Outlook mail"}
          </a>
        </>
      )}
      <details open={!configured} className="w-full">
        <summary className="cursor-pointer font-medium">{configured ? "Replace app credentials" : "Set up your Microsoft app"}</summary>
        <p className="my-3">In <a className="underline" href="https://entra.microsoft.com/" target="_blank" rel="noreferrer">Entra</a>, register a personal accounts app with delegated Calendars.ReadWrite and offline_access. Web redirect URI:</p>
        <code className="break-all">{redirect}</code>
        <form method="post" action="/api/outlook/connect" className="mt-4 grid gap-3">
          <label>Application (client) ID<input name="clientId" className={field} required autoComplete="off" /></label>
          <label>Client secret value<input name="secret" type="password" className={field} required autoComplete="new-password" /></label>
          <Button type="submit" variant="secondary">Save client</Button>
        </form>
      </details>
      <p className="text-muted">Disconnect removes local credentials. To revoke Microsoft permissions, visit <a className="underline" href="https://account.live.com/consent/Manage" target="_blank" rel="noreferrer">Microsoft account permissions</a>.</p>
    </section>
  );
}
