import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EventTypeDto } from "../dto/scheduling.dto";
import type { AnalysisResultDto } from "../services/SchedulingApplicationService";
import { SlotPilotWorkbench } from "./SlotPilotWorkbench";

const MOCK_EVENT_TYPES: EventTypeDto[] = [
  {
    id: 1,
    slug: "global-arch-sync",
    title: "Global Engineering Architecture Sync",
    description: "Panel sync",
    lengthInMinutes: 30,
    beforeBufferMinutes: 10,
    afterBufferMinutes: 15,
    minimumBookingNoticeMinutes: 30,
    schedulingMode: "collective",
    hosts: [
      {
        id: 101,
        username: "priya",
        name: "Priya Sharma",
        role: "Staff Backend Engineer",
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
    ],
  },
];

const MOCK_ANALYSIS: AnalysisResultDto = {
  mode: "sandbox",
  eventType: MOCK_EVENT_TYPES[0] as EventTypeDto,
  intent: {
    mode: "find_slots",
    durationMinutes: 30,
    bufferMinutes: 15,
    hostUsernames: ["priya", "oliver"],
    dayOffsetStart: 0,
    dayCount: 3,
    preferComfortableHours: true,
    summary: "Finding 30m slots across priya, oliver (15m buffer, 3d window)",
  },
  evaluatedSlots: [],
  topOpenSlots: [
    {
      startIso: "2026-12-17T10:00:00.000Z",
      endIso: "2026-12-17T10:30:00.000Z",
      available: true,
      fairnessScore: 88,
      assignedHostIds: [101, 102],
      hostLocalTimes: [
        {
          hostId: 101,
          hostName: "Priya Sharma",
          timeZone: "Asia/Kolkata",
          localLabel: "Thu 15:30–16:00",
          localHour: 15.5,
          comfort: "ideal",
        },
      ],
      conflicts: [],
    },
  ],
  conflictHighlights: [
    {
      startIso: "2026-12-17T11:00:00.000Z",
      endIso: "2026-12-17T11:30:00.000Z",
      available: false,
      fairnessScore: 0,
      assignedHostIds: [],
      hostLocalTimes: [],
      conflicts: [
        {
          hostId: 102,
          hostName: "Oliver Wright",
          timeZone: "Europe/London",
          code: "BUSY_EVENT",
          summary: 'Conflicts with "coss/ui Accessibility Audit"',
        },
      ],
    },
  ],
  bookings: [],
  stats: {
    totalSlotsEvaluated: 24,
    openCount: 1,
    blockedCount: 23,
    computeTimeMs: 1.2,
  },
};

describe("SlotPilotWorkbench", () => {
  it("renders ranked slots, conflict trace, and opens inline booking form", () => {
    vi.stubGlobal("fetch", vi.fn());

    render(
      <SlotPilotWorkbench
        initialEventTypes={MOCK_EVENT_TYPES}
        initialBookings={[]}
        initialAnalysis={MOCK_ANALYSIS}
        defaultStartDateIso="2026-12-17"
      />,
    );

    expect(screen.getByText("SlotPilot")).toBeInTheDocument();
    expect(screen.getByTestId("mode-indicator")).toHaveTextContent("Deterministic Sandbox");
    expect(screen.getByText("Score 88/100")).toBeInTheDocument();
    expect(screen.getByText(/coss\/ui Accessibility Audit/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(screen.getByLabelText("Attendee name")).toBeInTheDocument();
    expect(screen.getByLabelText("Attendee email")).toBeInTheDocument();
  });
});
