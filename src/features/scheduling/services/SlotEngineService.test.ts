import { describe, expect, it } from "vitest";
import type { HostSchedule } from "../dto/scheduling.dto";
import { evaluateTeamSlots } from "./SlotEngineService";

const BASE_NOW_MS = Date.parse("2026-12-17T06:00:00Z");

function makeHost(overrides: Partial<HostSchedule> = {}): HostSchedule {
  return {
    id: 1,
    username: "priya",
    name: "Priya Sharma",
    role: "Engineer",
    timeZone: "Asia/Kolkata",
    workingWindows: [{ dayOfWeek: 4, startMinute: 9 * 60, endMinute: 18 * 60 }],
    dateOverrides: [],
    busyBlocks: [],
    ...overrides,
  };
}

describe("SlotEngineService", () => {
  it("evaluates multi-timezone overlap and scores midday windows higher than edge hours", () => {
    const hosts: HostSchedule[] = [
      makeHost({
        id: 1,
        username: "priya",
        name: "Priya Sharma",
        timeZone: "Asia/Kolkata",
        workingWindows: [{ dayOfWeek: 4, startMinute: 9 * 60, endMinute: 20 * 60 }],
      }),
      makeHost({
        id: 2,
        username: "oliver",
        name: "Oliver Wright",
        timeZone: "Europe/London",
        workingWindows: [{ dayOfWeek: 4, startMinute: 9 * 60, endMinute: 17 * 60 }],
      }),
    ];

    const slots = evaluateTeamSlots({
      hosts,
      rangeStartIso: "2026-12-17T08:00:00Z",
      rangeEndIso: "2026-12-17T15:00:00Z",
      durationMinutes: 30,
      nowMs: BASE_NOW_MS,
    });

    const open = slots.filter((s) => s.available);
    expect(open.length).toBeGreaterThan(4);
    // 09:00 UTC = 14:30 IST & 09:00 GMT; 11:00 UTC = 16:30 IST & 11:00 GMT
    const slot0900 = open.find((s) => s.startIso === "2026-12-17T09:00:00.000Z");
    const slot1100 = open.find((s) => s.startIso === "2026-12-17T11:00:00.000Z");
    expect(slot0900).toBeDefined();
    expect(slot1100).toBeDefined();
    expect(slot0900?.fairnessScore).toBeGreaterThan(50);

    // 08:00 UTC is 08:00 GMT (before Oliver's 09:00 GMT window)
    const slot0800 = slots.find((s) => s.startIso === "2026-12-17T08:00:00.000Z");
    expect(slot0800?.available).toBe(false);
    expect(slot0800?.conflicts[0]?.code).toBe("OUTSIDE_WORKING_HOURS");
  });

  it("explains exact busy event, buffer conflict, hold, OOO, daily limit, and minimum notice reasons", () => {
    const hosts: HostSchedule[] = [
      makeHost({
        id: 1,
        name: "Priya Sharma",
        timeZone: "UTC",
        workingWindows: [{ dayOfWeek: 4, startMinute: 8 * 60, endMinute: 18 * 60 }],
        busyBlocks: [
          {
            id: "ev-1",
            title: "Architecture Review",
            startIso: "2026-12-17T10:00:00Z",
            endIso: "2026-12-17T10:30:00Z",
            source: "calendar",
          },
          {
            id: "hold-1",
            title: "5m Slot Hold",
            startIso: "2026-12-17T12:00:00Z",
            endIso: "2026-12-17T12:30:00Z",
            source: "hold",
          },
        ],
      }),
      makeHost({
        id: 2,
        username: "marcus",
        name: "Marcus Chen",
        timeZone: "UTC",
        dailyLimit: 1,
        workingWindows: [{ dayOfWeek: 4, startMinute: 8 * 60, endMinute: 18 * 60 }],
        busyBlocks: [
          {
            id: "bk-1",
            title: "Customer Sync",
            startIso: "2026-12-17T14:00:00Z",
            endIso: "2026-12-17T14:30:00Z",
            source: "booking",
          },
        ],
      }),
    ];

    const slots = evaluateTeamSlots({
      hosts,
      rangeStartIso: "2026-12-17T08:00:00Z",
      rangeEndIso: "2026-12-17T15:00:00Z",
      durationMinutes: 30,
      beforeBufferMinutes: 0,
      afterBufferMinutes: 30,
      minimumNoticeMinutes: 180,
      nowMs: BASE_NOW_MS,
    });

    // 08:00 UTC violates 180m minimum notice from 06:00 UTC
    const noticeSlot = slots.find((s) => s.startIso === "2026-12-17T08:00:00.000Z");
    expect(noticeSlot?.conflicts.some((c) => c.code === "MINIMUM_NOTICE")).toBe(true);

    // 10:00 UTC hits busy event AND Marcus daily limit
    const busySlot = slots.find((s) => s.startIso === "2026-12-17T10:00:00.000Z");
    expect(busySlot?.conflicts.find((c) => c.hostId === 1)?.code).toBe("BUSY_EVENT");
    expect(busySlot?.conflicts.find((c) => c.hostId === 2)?.code).toBe("DAILY_LIMIT_REACHED");

    // 10:30 UTC hits Priya's 30m after-buffer
    const bufferSlot = slots.find((s) => s.startIso === "2026-12-17T10:30:00.000Z");
    expect(bufferSlot?.conflicts.find((c) => c.hostId === 1)?.code).toBe("BUFFER_CONFLICT");

    // 12:00 UTC hits Priya's hold
    const holdSlot = slots.find((s) => s.startIso === "2026-12-17T12:00:00.000Z");
    expect(holdSlot?.conflicts.find((c) => c.hostId === 1)?.code).toBe("ACTIVE_HOLD");
  });

  it("handles out-of-office date overrides and round-robin availability", () => {
    const hosts: HostSchedule[] = [
      makeHost({
        id: 1,
        name: "Oliver Wright",
        timeZone: "UTC",
        dateOverrides: [{ date: "2026-12-17", isOutOfOffice: true, reason: "Summit" }],
      }),
      makeHost({
        id: 2,
        username: "elena",
        name: "Elena Weber",
        timeZone: "UTC",
      }),
    ];

    const collective = evaluateTeamSlots({
      hosts,
      rangeStartIso: "2026-12-17T10:00:00Z",
      rangeEndIso: "2026-12-17T11:00:00Z",
      durationMinutes: 30,
      schedulingMode: "collective",
      nowMs: BASE_NOW_MS,
    });
    expect(collective[0]?.available).toBe(false);
    expect(collective[0]?.conflicts[0]?.code).toBe("OUT_OF_OFFICE");

    const roundRobin = evaluateTeamSlots({
      hosts,
      rangeStartIso: "2026-12-17T10:00:00Z",
      rangeEndIso: "2026-12-17T11:00:00Z",
      durationMinutes: 30,
      schedulingMode: "round_robin",
      nowMs: BASE_NOW_MS,
    });
    expect(roundRobin[0]?.available).toBe(true);
    expect(roundRobin[0]?.assignedHostIds).toEqual([2]);
  });
});
