// D5 may be installed while the creation feature flag remains off.
// Only a missing time_zone column permits a legacy read. Other errors propagate.
type ReadResult = { error: { code: string; message: string } | null };
export async function readBriefsWithOptionalZone<T extends ReadResult>(
  read: (withZone: boolean) => PromiseLike<T>, flagOn: boolean,
): Promise<{ result: T; zoneOn: boolean }> {
  const result = await read(true);
  const missingZone = !!result.error && ["42703", "PGRST204"].includes(result.error.code)
    && result.error.message.includes("time_zone");
  if (missingZone && !flagOn) return { result: await read(false), zoneOn: false };
  return { result, zoneOn: !missingZone };
}
