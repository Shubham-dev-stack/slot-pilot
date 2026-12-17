import { describe, expect, it } from "vitest";
import type { HostSchedule } from "../dto/scheduling.dto";
import { parseSchedulingIntent } from "./IntentParserService";

const HOSTS: HostSchedule[] = [
  {
    id: 101,
    username: "priya",
    name: "Priya Sharma",
    role: "Staff Backend",
    timeZone: "Asia/Kolkata",
    workingWindows: [],
    dateOverrides: [],
    busyBlocks: [],
  },
  {
    id: 102,
    username: "oliver",
    name: "Oliver Wright",
    role: "Design Engineer",
    timeZone: "Europe/London",
    workingWindows: [],
    dateOverrides: [],
    busyBlocks: [],
  },
  {
    id: 103,
    username: "marcus",
    name: "Marcus Chen",
    role: "Enterprise Lead",
    timeZone: "America/New_York",
    workingWindows: [],
    dateOverrides: [],
    busyBlocks: [],
  },
];

describe("IntentParserService", () => {
  it("parses multi-host timezone aliases, duration, and buffer accurately", () => {
    const intent = parseSchedulingIntent(
      "Find 45m sync across IST and London tomorrow with 10m buffer",
      HOSTS,
    );
    expect(intent.mode).toBe("find_slots");
    expect(intent.durationMinutes).toBe(45);
    expect(intent.bufferMinutes).toBe(10);
    expect(intent.dayOffsetStart).toBe(1);
    expect(intent.dayCount).toBe(1);
    expect(intent.hostUsernames).toEqual(["priya", "oliver"]);
    expect(intent.preferComfortableHours).toBe(true);
  });

  it("detects conflict explanation questions and parses target hour", () => {
    const intent = parseSchedulingIntent("Why wasn't Marcus available at 10:00 EST?", HOSTS);
    expect(intent.mode).toBe("explain_conflict");
    expect(intent.hostUsernames).toEqual(["marcus"]);
    expect(intent.targetHourUtc).toBe(15);
    expect(intent.targetMinuteUtc).toBe(0);
  });

  it("switches to earliest-first preference for urgent requests", () => {
    const intent = parseSchedulingIntent(
      "Need an ASAP 1hr call with Priya and Oliver next week",
      HOSTS,
    );
    expect(intent.durationMinutes).toBe(60);
    expect(intent.dayCount).toBe(5);
    expect(intent.preferComfortableHours).toBe(false);
    expect(intent.hostUsernames).toEqual(["priya", "oliver"]);
  });
});
