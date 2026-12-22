import "server-only";

import { z } from "zod";
import { GoogleError } from "@/lib/google/errors";
import { graph, graphRequest } from "./account";

const inbox = `${graph}/mailFolders/inbox/messages`;
const message = z.object({
  id: z.string(),
  subject: z.string().nullish(),
  from: z.object({ emailAddress: z.object({ name: z.string().nullish(), address: z.string().nullish() }) }).nullish(),
  receivedDateTime: z.iso.datetime({ offset: true }),
  isRead: z.boolean(),
  bodyPreview: z.string().nullish(),
});
const page = z.object({ value: z.array(message), "@odata.nextLink": z.string().optional() });
const detail = z.object({ body: z.object({ contentType: z.string(), content: z.string() }) });

export async function readInbox(calendarId: string, { cursor, selected, query = "" }: {
  cursor?: string; selected?: string; query?: string;
} = {}) {
  const url = new URL(cursor || inbox);
  if (url.origin + url.pathname !== inbox || url.username || url.password) throw new GoogleError("unavailable", "Invalid Inbox page. Refresh the Inbox.");
  if (!cursor) {
    url.searchParams.set("$top", "25");
    url.searchParams.set("$select", "id,subject,from,receivedDateTime,isRead,bodyPreview");
    // Graph orders search hits itself and rejects an explicit $orderby with $search.
    if (query.trim()) url.searchParams.set("$search", JSON.stringify(query.trim()));
    else url.searchParams.set("$orderby", "receivedDateTime desc");
  }
  const response = await graphRequest(calendarId, url.href);
  if (!response.ok) throw new GoogleError("unavailable", "Your Outlook Inbox was not found.");
  const data = page.parse(await response.json());
  let body: string | undefined;
  if (selected && data.value.some((entry) => entry.id === selected)) {
    const item = await graphRequest(calendarId, `${inbox}/${encodeURIComponent(selected)}?$select=body`);
    if (!item.ok) throw new GoogleError("unavailable", "The message has moved. Refresh your Inbox.");
    const result = detail.parse(await item.json());
    body = result.body.contentType.toLowerCase() === "text" ? result.body.content : "No plain text available. Open this message in Outlook.";
  }
  return { messages: data.value, next: data["@odata.nextLink"], body };
}
