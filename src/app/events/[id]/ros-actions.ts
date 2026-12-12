"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseRos, rosError } from "@/lib/ros";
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
