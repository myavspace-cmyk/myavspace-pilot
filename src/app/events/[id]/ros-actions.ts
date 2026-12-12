"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseRos, parseRosCsv, rosError } from "@/lib/ros";
import { guardRecord } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID = /^[0-9a-f-]{36}$/i;
function back(ev: string, q: Record<string, string>): never {
  revalidatePath(`/events/${ev}`);
  redirect(`/events/${ev}?${new URLSearchParams(q)}#run-of-show`);
}

// Every write goes through the database RPCs, which check the flag, the caller's role and the room, and audit.
export async function saveRosDay(f: FormData) {
  const ev = v(f, "event"), room = v(f, "room"), day = v(f, "day");
  if (!UUID.test(ev) || !UUID.test(room) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) redirect("/");
  await guardRecord("event", ev);
  const { items, errors } = parseRos(v(f, "items"));
  if (errors.length) back(ev, { err: errors.slice(0, 3).join(" "), room, day });
  const sb = await createClient();
  const { error } = await sb.rpc("ros_items_replace", { p_event: ev, p_room: room, p_day: day, p_expected_version: Number(v(f, "version")), p_items: items });
  back(ev, error ? { err: rosError(error.message), room, day } : { msg: "Run of show saved.", room, day });
}

export async function saveRosRoom(f: FormData) {
  const ev = v(f, "event"), room = v(f, "room");
  if (!UUID.test(ev) || (room && !UUID.test(room))) redirect("/");
  await guardRecord("event", ev);
  const name = v(f, "name");
  if (!name || name.length > 80) back(ev, { err: "A room name of 1 to 80 characters is required." });
  const sb = await createClient();
  const { error } = await sb.rpc("ros_room_save", { p_event: ev, p_room: room || null, p_name: name, p_floor: v(f, "floor") || null, p_capacity: null, p_notes: null });
  back(ev, error ? { err: rosError(error.message) } : { msg: room ? "Room updated." : "Room added." });
}

// ---- Management (all re-checked in the database: flag, producer/admin role, same show, audit) ----
const okMsg = (ev: string, msg: string, extra: Record<string, string> = {}) => back(ev, { msg, ...extra });
async function rpc(ev: string, name: string, args: Record<string, unknown>, msg: string, extra: Record<string, string> = {}) {
  await guardRecord("event", ev);
  const sb = await createClient();
  const { error } = await sb.rpc(name, args);
  if (error) back(ev, { err: rosError(error.message), ...extra });
  okMsg(ev, msg, extra);
}

/** CSV import for one room and day (replaces that day, like the editor; needs the room's current version). */
export async function importRosCsv(f: FormData) {
  const ev = v(f, "event"), room = v(f, "room"), day = v(f, "day");
  if (!UUID.test(ev) || !UUID.test(room) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) redirect("/");
  if (f.get("confirm") !== "on") back(ev, { err: "Tick the box to replace this day's run of show.", room, day });
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) back(ev, { err: "Choose a CSV file.", room, day });
  if (file.size > 200_000) back(ev, { err: "The file is too large (up to 200 KB).", room, day });
  const { items, errors } = parseRosCsv(await file.text());
  if (errors.length) back(ev, { err: errors.slice(0, 3).join(" "), room, day });
  await rpc(ev, "ros_items_replace", { p_event: ev, p_room: room, p_day: day, p_expected_version: Number(v(f, "version")), p_items: items }, `Imported ${items.length} items.`, { room, day });
}

export async function renameRoom(f: FormData) {
  const ev = v(f, "event"), room = v(f, "room"), name = v(f, "name");
  if (!UUID.test(ev) || !UUID.test(room)) redirect("/");
  if (!name || name.length > 80) back(ev, { err: "A room name of 1 to 80 characters is required." });
  await rpc(ev, "ros_room_save", { p_event: ev, p_room: room, p_name: name, p_floor: v(f, "floor") || null, p_capacity: null, p_notes: null }, "Room updated.");
}

export async function deleteRoom(f: FormData) {
  const ev = v(f, "event"), room = v(f, "room");
  if (!UUID.test(ev) || !UUID.test(room)) redirect("/");
  if (f.get("confirm") !== "on") back(ev, { err: "Tick the box to confirm removing the room and its run of show." });
  await rpc(ev, "ros_room_delete", { p_event: ev, p_room: room, p_detach: f.get("detach") === "on" }, "Room removed.");
}

export async function assignRoom(f: FormData) {
  const ev = v(f, "event"), req = v(f, "request"), room = v(f, "room");
  if (!UUID.test(ev) || !UUID.test(req) || (room && !UUID.test(room))) redirect("/");
  await rpc(ev, "ros_assign_room", { p_event: ev, p_request: req, p_room: room || null }, room ? "Crew position assigned to the room." : "Room assignment cleared.");
}

export async function setSharing(f: FormData) {
  const ev = v(f, "event"), org = v(f, "org"), room = v(f, "room"), level = v(f, "level");
  if (!UUID.test(ev) || !UUID.test(org) || (room && !UUID.test(room)) || !["", "viewer", "editor"].includes(level)) redirect("/");
  await rpc(ev, "ros_access_set", { p_event: ev, p_room: room || null, p_org: org, p_level: level || null }, level ? "Sharing updated." : "Sharing removed.");
}

export async function setTimeZone(f: FormData) {
  const ev = v(f, "event"), tz = v(f, "tz");
  if (!UUID.test(ev) || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) || tz.length > 64) back(ev, { err: "Choose a time zone from the list." });
  let expected: Record<string, number> = {};
  try { expected = JSON.parse(v(f, "versions") || "{}"); } catch { back(ev, { err: "Reload the page and try again." }); }
  if (f.get("confirm") !== "on") back(ev, { err: "Tick the box to confirm. Every room's times keep their clock time in the new zone." });
  await rpc(ev, "ros_event_tz_set", { p_event: ev, p_tz: tz, p_expected: expected }, `Time zone set to ${tz}.`);
}
