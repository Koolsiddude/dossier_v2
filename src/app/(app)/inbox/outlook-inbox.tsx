import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { Button, buttonClassName } from "@/components/ui/button";
import { GoogleError } from "@/lib/google/errors";
import { calendarOf, mailEnabled } from "@/lib/outlook/account";
import { readInbox } from "@/lib/outlook/inbox";

function inboxHref(query: string, cursor?: string, selected?: string) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (cursor) params.set("cursor", cursor);
  if (selected) params.set("message", selected);
  return params.size ? `/inbox?${params}` : "/inbox";
}

export async function OutlookInbox({ account, timeZone, cursor, selected, query }: {
  account: string; timeZone?: string; cursor?: string; selected?: string; query: string;
}) {
  const enabled = mailEnabled(account);
  const header = (
    <PageHeader
      title="Outlook Inbox"
      description="Read-only. Dossier does not mark messages read, save them or send them to AI. Your calendar is on the dashboard."
      actions={<><Link href="/">Dashboard</Link><Link href="/inbox?provider=google">Gmail</Link><Link href="/settings?section=outlook">Settings</Link></>}
    />
  );
  const panel = "mx-10 mb-8 max-w-[860px] rounded-panel border border-line-card bg-card p-5 text-sm";
  if (!enabled) return (
    <>{header}<div className={panel}>
      <p className="mb-4">Calendar access does not grant mail access. Microsoft will ask for Mail.Read, which allows reading your mailbox. Only Inbox messages are displayed here.</p>
      <a className={buttonClassName()} href="/api/outlook/connect?mail=read">Allow read-only Outlook mail</a>
    </div></>
  );
  const search = (
    <form action="/inbox" method="get" role="search" aria-label="Outlook Inbox" className="mb-4 flex flex-wrap items-center gap-3">
      <input
        key={query}
        type="search"
        name="q"
        aria-label="Search Outlook Inbox"
        placeholder="Search sender, subject or message text"
        defaultValue={query}
        className="min-w-[180px] flex-1 rounded-control border border-line-input bg-input px-3 py-2 text-sm placeholder:text-muted focus-visible:border-primary"
      />
      <Button type="submit">Search</Button>
      {query && <Link href="/inbox" prefetch={false} className="underline">Clear search</Link>}
    </form>
  );
  let result;
  try {
    result = await readInbox(calendarOf(account), { cursor, selected, query });
  } catch (error) {
    return <>{header}<div className={panel}>{search}<div role="alert">
      {error instanceof GoogleError ? error.message : "Could not load Outlook mail. Refresh your Inbox or reconnect Outlook."}{" "}
      <a className="underline" href={inboxHref(query)}>Refresh</a>{" · "}
      <a className="underline" href="/api/outlook/connect?mail=read">Reconnect mail</a>
    </div></div></>;
  }
  const date = new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" });
  return (
    <>{header}<div className={panel}>
      {search}
      {!query && <a className="underline" href="/inbox">Refresh latest</a>}
      {!result.messages.length && <p role="status" className="py-5">{query ? `No Inbox messages found for “${query}”.` : "Your Inbox is empty."}</p>}
      {result.messages.map((item) => {
        const sender = item.from?.emailAddress;
        const open = selected === item.id;
        const href = inboxHref(query, cursor, open ? undefined : item.id);
        return (
          <article key={item.id} className="my-3 border-t border-line-card pt-3">
            <Link href={href} prefetch={false} scroll={false} aria-expanded={open} className="block rounded-control p-2 hover:bg-hover">
              <span className="float-right text-meta text-muted">{date.format(new Date(item.receivedDateTime))}</span>
              <span>{sender?.name || sender?.address || "Unknown sender"}</span>
              <p className="break-words font-medium">{!item.isRead && "Unread · "}{item.subject || "(No subject)"}</p>
              {!open && <p className="truncate text-muted">{item.bodyPreview}</p>}
            </Link>
            {open && <div className="whitespace-pre-wrap break-words p-2">{result.body || "(Empty message)"}</div>}
          </article>
        );
      })}
      {result.next && <Link prefetch={false} href={inboxHref(query, result.next)} className={buttonClassName("secondary")}>{query ? "More results" : "Older messages"}</Link>}
    </div></>
  );
}
