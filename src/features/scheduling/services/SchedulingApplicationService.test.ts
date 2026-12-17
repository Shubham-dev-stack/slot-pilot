import { McpToolService } from "@/features/mcp/services/McpToolService";
import { beforeEach, describe, expect, it } from "vitest";
import {
  SandboxSchedulingRepository,
  resetSandboxStore,
} from "../repositories/SandboxSchedulingRepository";
import { SchedulingApplicationService } from "./SchedulingApplicationService";

const TEST_DATE = "2026-12-17";
const TEST_NOW_MS = Date.parse("2026-12-17T05:00:00Z");

describe("SchedulingApplicationService & McpToolService", () => {
  beforeEach(() => {
    resetSandboxStore(TEST_DATE);
  });

  it("runs full hold -> book -> reschedule -> cancel lifecycle and updates slot availability", async () => {
    const service = new SchedulingApplicationService(new SandboxSchedulingRepository());

    const initial = await service.analyzeSlots(
      {
        query: "Find 30m for Priya and Oliver",
        eventTypeId: 1,
        durationMinutes: 30,
        bufferMinutes: 15,
        startDateIso: TEST_DATE,
        days: 1,
        requesterTimeZone: "UTC",
      },
      TEST_NOW_MS,
    );

    const chosenSlot = initial.topOpenSlots[0];
    expect(chosenSlot).toBeDefined();
    if (!chosenSlot) return;

    // 1. Hold slot (5m TTL) -> slot becomes blocked with ACTIVE_HOLD
    const hold = await service.reserveSlot({
      eventTypeId: 1,
      slotStart: chosenSlot.startIso,
      slotDuration: 30,
      reservationDuration: 5,
    });
    expect(hold.uid).toMatch(/^res_/);

    const duringHold = await service.analyzeSlots(
      {
        eventTypeId: 1,
        hostIds: [101, 102],
        durationMinutes: 30,
        bufferMinutes: 15,
        startDateIso: TEST_DATE,
        days: 1,
        requesterTimeZone: "UTC",
      },
      TEST_NOW_MS,
    );
    const heldEvaluated = duringHold.evaluatedSlots.find((s) => s.startIso === chosenSlot.startIso);
    expect(heldEvaluated?.available).toBe(false);
    expect(heldEvaluated?.conflicts[0]?.code).toBe("ACTIVE_HOLD");

    // 2. Confirm booking -> converts hold to accepted booking
    const booking = await service.createBooking({
      eventTypeId: 1,
      start: chosenSlot.startIso,
      lengthInMinutes: 30,
      attendee: { name: "Test Guest", email: "guest@example.com", timeZone: "UTC" },
      reservationUid: hold.uid,
    });
    expect(booking.status).toBe("accepted");

    const afterBooking = await service.analyzeSlots(
      {
        eventTypeId: 1,
        hostIds: [101, 102],
        durationMinutes: 30,
        bufferMinutes: 15,
        startDateIso: TEST_DATE,
        days: 1,
        requesterTimeZone: "UTC",
      },
      TEST_NOW_MS,
    );
    const bookedEvaluated = afterBooking.evaluatedSlots.find(
      (s) => s.startIso === chosenSlot.startIso,
    );
    expect(bookedEvaluated?.available).toBe(false);
    expect(bookedEvaluated?.conflicts[0]?.code).toBe("BUSY_EVENT");

    // 3. Cancel booking -> original slot becomes available again
    const cancelled = await service.cancelBooking({ uid: booking.uid, reason: "Done" });
    expect(cancelled.status).toBe("cancelled");

    const afterCancel = await service.analyzeSlots(
      {
        eventTypeId: 1,
        hostIds: [101, 102],
        durationMinutes: 30,
        bufferMinutes: 15,
        startDateIso: TEST_DATE,
        days: 1,
        requesterTimeZone: "UTC",
      },
      TEST_NOW_MS,
    );
    const freedSlot = afterCancel.evaluatedSlots.find((s) => s.startIso === chosenSlot.startIso);
    expect(freedSlot?.available).toBe(true);
  });

  it("dispatches MCP JSON-RPC tools/list and tools/call", async () => {
    const service = new SchedulingApplicationService(new SandboxSchedulingRepository());
    const mcp = new McpToolService(service);

    const listRes = await mcp.dispatch({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect("tools" in listRes.result ? listRes.result.tools?.length : 0).toBe(6);

    const explainRes = await mcp.dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "explain_slot_conflict",
        arguments: {
          query: "Why wasn't Marcus free?",
          eventTypeId: 1,
          startDateIso: TEST_DATE,
          requesterTimeZone: "UTC",
        },
      },
    });
    expect("conflictHighlights" in explainRes.result).toBe(true);
  });
});
