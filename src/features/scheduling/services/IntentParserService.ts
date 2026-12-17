import type { HostSchedule, ParsedIntentDto } from "../dto/scheduling.dto";

const TIMEZONE_ALIASES: Array<{ keywords: string[]; timeZone: string }> = [
  {
    keywords: ["ist", "india", "bangalore", "bengaluru", "delhi", "mumbai"],
    timeZone: "Asia/Kolkata",
  },
  { keywords: ["uk", "london", "gmt", "bst"], timeZone: "Europe/London" },
  { keywords: ["est", "edt", "new york", "ny", "eastern"], timeZone: "America/New_York" },
  { keywords: ["berlin", "cet", "cest", "germany", "europe"], timeZone: "Europe/Berlin" },
];

export function parseSchedulingIntent(
  rawQuery: string,
  availableHosts: HostSchedule[],
): ParsedIntentDto {
  const query = rawQuery.trim();
  const lower = query.toLowerCase();

  const isConflictQuestion =
    /\bwhy\b|\bblocked\b|\bunavailable\b|\bconflict\b|\bnot free\b|\bwasn't\b/.test(lower);

  const durationMatch = lower.match(/(\d{2,3})\s*(?:m|min|mins|minutes?)\b/);
  const hourMatch = lower.match(/(\d)\s*(?:h|hr|hrs|hours?)\b/);
  let durationMinutes = 30;
  if (durationMatch?.[1]) {
    durationMinutes = Math.min(180, Math.max(15, Number.parseInt(durationMatch[1], 10)));
  } else if (hourMatch?.[1]) {
    durationMinutes = Math.min(180, Math.max(15, Number.parseInt(hourMatch[1], 10) * 60));
  }

  const bufferMatch = lower.match(/(\d{1,2})\s*(?:m|min|mins|minutes?)\s*buffer\b/);
  const bufferMinutes = bufferMatch?.[1]
    ? Math.min(60, Math.max(0, Number.parseInt(bufferMatch[1], 10)))
    : 15;

  const matchedUsernames = new Set<string>();
  for (const host of availableHosts) {
    const firstName = host.name.split(" ")[0]?.toLowerCase() ?? "";
    if (
      lower.includes(host.username.toLowerCase()) ||
      lower.includes(host.name.toLowerCase()) ||
      (firstName.length > 2 && new RegExp(`\\b${firstName}\\b`).test(lower))
    ) {
      matchedUsernames.add(host.username);
    }
  }

  for (const alias of TIMEZONE_ALIASES) {
    if (alias.keywords.some((kw) => new RegExp(`\\b${kw}\\b`).test(lower))) {
      for (const host of availableHosts) {
        if (host.timeZone === alias.timeZone) {
          matchedUsernames.add(host.username);
        }
      }
    }
  }

  const hostUsernames =
    matchedUsernames.size > 0
      ? Array.from(matchedUsernames)
      : availableHosts.map((h) => h.username);

  let dayOffsetStart = 0;
  let dayCount = 3;
  if (/\btomorrow\b/.test(lower)) {
    dayOffsetStart = 1;
    dayCount = 1;
  } else if (/\btoday\b/.test(lower)) {
    dayOffsetStart = 0;
    dayCount = 1;
  } else if (/\bnext week\b|\bweek\b/.test(lower)) {
    dayOffsetStart = 0;
    dayCount = 5;
  }

  let targetHourUtc: number | undefined;
  let targetMinuteUtc: number | undefined;
  const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(utc|ist|est|gmt)?\b/);
  if (timeMatch?.[1]) {
    let hour = Number.parseInt(timeMatch[1], 10);
    const minute = timeMatch[2] ? Number.parseInt(timeMatch[2], 10) : 0;
    const meridiem = timeMatch[3];
    const tzHint = timeMatch[4];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;

    // Convert quick timezone hints to UTC hour for conflict lookup
    let offsetMinutes = 0;
    if (tzHint === "ist") offsetMinutes = 330;
    if (tzHint === "est") offsetMinutes = -300;
    const utcTotalMinutes = (((hour * 60 + minute - offsetMinutes) % 1440) + 1440) % 1440;
    targetHourUtc = Math.floor(utcTotalMinutes / 60);
    targetMinuteUtc = utcTotalMinutes % 60;
  }

  const preferComfortableHours = !/\basap\b|\bearliest\b|\burgent\b/.test(lower);

  const summary = isConflictQuestion
    ? `Inspecting conflicts for ${hostUsernames.join(", ")} (${durationMinutes}m, ${bufferMinutes}m buffer)`
    : `Finding ${durationMinutes}m slots across ${hostUsernames.join(", ")} (${bufferMinutes}m buffer, ${dayCount}d window)`;

  return {
    mode: isConflictQuestion ? "explain_conflict" : "find_slots",
    durationMinutes,
    bufferMinutes,
    hostUsernames,
    dayOffsetStart,
    dayCount,
    targetHourUtc,
    targetMinuteUtc,
    preferComfortableHours,
    summary,
  };
}
