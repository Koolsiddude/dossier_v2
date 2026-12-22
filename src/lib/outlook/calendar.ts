import "server-only";

import { z } from "zod";

import type { CalendarEvent, InterviewEvent } from "@/lib/google/calendar";
import { GoogleError } from "@/lib/google/errors";
import { graph, graphRequest } from "./account";

const time = z.object({ dateTime: z.string() });
const schema = z.object({
  id: z.string().min(1),
  subject: z.string().nullish(),
  isCancelled: z.boolean().optional(),
  isAllDay: z.boolean().optional(),
  webLink: z.string().nullish(),
  start: time,
  end: time,
  location: z.object({ displayName: z.string().nullish() }).nullish(),
  attendees: z.array(z.object({ emailAddress: z.object({ name: z.string().nullish(), address: z.string().nullish() }) })).optional(),
});
const fields = "id,subject,start,end,isAllDay,isCancelled,webLink";
const eventUrl = (id: string) => `${graph}/events/${encodeURIComponent(id)}`;
const dates = ({ start, end }: { start: Date; end: Date }) => ({
  start: { dateTime: start.toISOString().slice(0, -1), timeZone: "UTC" },
  end: { dateTime: end.toISOString().slice(0, -1), timeZone: "UTC" },
});
const unavailable = () => new GoogleError("unavailable", "Could not read your Outlook calendar. Try reconnecting in Settings.");

function utc(value: string) {
  const date = new Date(/(Z|[+-]\d\d:\d\d)$/i.test(value) ? value : `${value}Z`);
  if (!Number.isFinite(date.getTime())) throw unavailable();
  return date;
}

function readEvent(data: unknown): CalendarEvent {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw unavailable();
  const event = parsed.data;
  const link = event.webLink ?? "";
  return {
    id: event.id,
    title: event.subject ?? "",
    cancelled: Boolean(event.isCancelled),
    link: /^https:\/\/outlook\.(live|office|office365)\.com\//i.test(link) ? link : "",
    start: event.isAllDay ? null : utc(event.start.dateTime),
    end: event.isAllDay ? null : utc(event.end.dateTime),
    startDate: event.isAllDay ? event.start.dateTime.slice(0, 10) : null,
    endDate: event.isAllDay ? event.end.dateTime.slice(0, 10) : null,
    applicationId: null,
    place: event.location?.displayName ?? "",
    people: (event.attendees ?? []).map(({ emailAddress }) => emailAddress.name || emailAddress.address || "").filter(Boolean),
  };
}

export async function listEvents(calendarId: string, from: Date, to: Date, signal?: AbortSignal) {
  const params = new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $select: fields, $top: "250" });
  let next: string | undefined = `${graph}/calendarView?${params}`;
  const events: CalendarEvent[] = [];
  const page = z.object({ value: z.array(z.unknown()), "@odata.nextLink": z.string().optional() });
  while (next) {
    const response = await graphRequest(calendarId, next, { signal });
    if (!response.ok) throw unavailable();
    const data = page.safeParse(await response.json());
    if (!data.success) throw unavailable();
    events.push(...data.data.value.map(readEvent).filter((event) => !event.cancelled));
    next = data.data["@odata.nextLink"];
  }
  return events;
}

export async function getEvent(calendarId: string, id: string, signal?: AbortSignal) {
  const response = await graphRequest(calendarId, `${eventUrl(id)}?$select=${fields},location,attendees`, { signal });
  if (response.status === 404) {
    const error = await response.json();
    if (error?.error?.code === "ErrorItemNotFound") return null;
    throw unavailable();
  }
  const event = readEvent(await response.json());
  return event.cancelled ? null : event;
}

export async function createEvent(calendarId: string, event: InterviewEvent) {
  const response = await graphRequest(calendarId, `${graph}/events`, {
    method: "POST",
    body: JSON.stringify({
      subject: event.summary,
      body: { contentType: "text", content: event.description },
      ...dates(event),
    }),
  });
  if (!response.ok) throw unavailable();
  const created = readEvent(await response.json());
  return { id: created.id, htmlLink: created.link };
}

export async function moveEvent(calendarId: string, id: string, event: { start: Date; end: Date; timeZone: string }) {
  const response = await graphRequest(calendarId, eventUrl(id), { method: "PATCH", body: JSON.stringify(dates(event)) });
  if (!response.ok) throw unavailable();
  return readEvent(await response.json());
}

export async function deleteEvent(calendarId: string, id: string) {
  const response = await graphRequest(calendarId, eventUrl(id), { method: "DELETE" });
  if (!response.ok && (await response.json())?.error?.code !== "ErrorItemNotFound") throw unavailable();
}
