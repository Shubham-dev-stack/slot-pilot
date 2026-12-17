"use client";

import type {
  BookingDto,
  EvaluatedSlotDto,
  EventTypeDto,
  SlotConflictReason,
  SlotReservationDto,
} from "@/features/scheduling/dto/scheduling.dto";
import type { AnalysisResultDto } from "@/features/scheduling/services/SchedulingApplicationService";
import { format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import {
  AlertTriangle,
  CalendarCheck2,
  Clock,
  KeyRound,
  Lock,
  Search,
  Sparkles,
  Terminal,
  Users,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type RightTab = "conflicts" | "bookings" | "mcp";

const SAMPLE_PROMPTS = [
  "Find 30m sync across IST, London, and Berlin with 15m buffer",
  "Why wasn't Marcus available in New York?",
  "Earliest 45m slot for Priya and Oliver tomorrow",
  "Find 30m next week across all engineers",
];

function formatHostLocalRange(startIso: string, endIso: string, timeZone: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  return `${formatInTimeZone(start, timeZone, "EEE MMM d, HH:mm")}–${formatInTimeZone(end, timeZone, "HH:mm")}`;
}

function conflictBadgeLabel(code: SlotConflictReason["code"]): string {
  switch (code) {
    case "BUSY_EVENT":
      return "Busy";
    case "BUFFER_CONFLICT":
      return "Buffer";
    case "OUT_OF_OFFICE":
      return "OOO";
    case "DAILY_LIMIT_REACHED":
      return "Daily Cap";
    case "ACTIVE_HOLD":
      return "5m Hold";
    case "MINIMUM_NOTICE":
      return "Notice";
    case "OUTSIDE_WORKING_HOURS":
      return "Off-Hours";
  }
}

export function SlotPilotWorkbench({
  initialEventTypes,
  initialBookings,
  initialAnalysis,
  defaultStartDateIso,
}: {
  initialEventTypes: EventTypeDto[];
  initialBookings: BookingDto[];
  initialAnalysis: AnalysisResultDto;
  defaultStartDateIso: string;
}) {
  const [eventTypes, setEventTypes] = useState<EventTypeDto[]>(initialEventTypes);
  const [selectedEventTypeId, setSelectedEventTypeId] = useState<number>(
    initialEventTypes[0]?.id ?? 1,
  );
  const [analysis, setAnalysis] = useState<AnalysisResultDto>(initialAnalysis);
  const [bookings, setBookings] = useState<BookingDto[]>(initialBookings);

  const [query, setQuery] = useState<string>(SAMPLE_PROMPTS[0] ?? "");
  const [startDateIso, setStartDateIso] = useState<string>(defaultStartDateIso);
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [bufferMinutes, setBufferMinutes] = useState<number>(15);
  const [selectedHostIds, setSelectedHostIds] = useState<number[]>(
    initialEventTypes[0]?.hosts.map((h) => h.id) ?? [],
  );

  const [apiKeyInput, setApiKeyInput] = useState<string>("");
  const [activeApiKey, setActiveApiKey] = useState<string>("");
  const [showApiKeyDrawer, setShowApiKeyDrawer] = useState<boolean>(false);

  const [rightTab, setRightTab] = useState<RightTab>("conflicts");
  const [activeHold, setActiveHold] = useState<SlotReservationDto | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number>(0);

  const [bookingSlot, setBookingSlot] = useState<EvaluatedSlotDto | null>(null);
  const [attendeeName, setAttendeeName] = useState<string>("Shubham Kumar");
  const [attendeeEmail, setAttendeeEmail] = useState<string>("shubham@example.com");
  const [attendeeTimeZone, setAttendeeTimeZone] = useState<string>("Asia/Kolkata");

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const [mcpLog, setMcpLog] = useState<
    Array<{ method: string; payload: unknown; response: unknown }>
  >([]);

  const currentEventType = useMemo(
    () => eventTypes.find((e) => e.id === selectedEventTypeId) ?? eventTypes[0],
    [eventTypes, selectedEventTypeId],
  );

  const requestHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (activeApiKey.trim()) {
      headers["x-cal-api-key"] = activeApiKey.trim();
    }
    return headers;
  }, [activeApiKey]);

  useEffect(() => {
    if (!activeHold) {
      setHoldSecondsLeft(0);
      return;
    }
    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.floor((Date.parse(activeHold.expiresAt) - Date.now()) / 1000),
      );
      setHoldSecondsLeft(remaining);
      if (remaining === 0) {
        setActiveHold(null);
      }
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, [activeHold]);

  const runAnalysis = useCallback(
    async (overrides?: {
      queryText?: string;
      eventTypeId?: number;
      hostIds?: number[];
      duration?: number;
      buffer?: number;
      dateIso?: string;
    }) => {
      setIsLoading(true);
      setStatusBanner(null);
      try {
        const body = {
          query: overrides?.queryText ?? query,
          eventTypeId: overrides?.eventTypeId ?? selectedEventTypeId,
          hostIds: overrides?.hostIds ?? selectedHostIds,
          durationMinutes: overrides?.duration ?? durationMinutes,
          bufferMinutes: overrides?.buffer ?? bufferMinutes,
          startDateIso: overrides?.dateIso ?? startDateIso,
          days: 3,
          requesterTimeZone: attendeeTimeZone,
        };

        const res = await fetch("/api/scheduling/analyze", {
          method: "POST",
          headers: requestHeaders(),
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok || json.status !== "success") {
          throw new Error(json.error?.message ?? "Failed to evaluate slots");
        }

        const nextAnalysis = json.data as AnalysisResultDto;
        setAnalysis(nextAnalysis);
        setBookings(nextAnalysis.bookings);

        if (nextAnalysis.intent?.mode === "explain_conflict") {
          setRightTab("conflicts");
        }

        setMcpLog((prev) => [
          {
            method:
              nextAnalysis.intent?.mode === "explain_conflict"
                ? "tools/call: explain_slot_conflict"
                : "tools/call: find_team_slots",
            payload: body,
            response: {
              openCount: nextAnalysis.stats.openCount,
              blockedCount: nextAnalysis.stats.blockedCount,
              computeTimeMs: nextAnalysis.stats.computeTimeMs,
              topSlot: nextAnalysis.topOpenSlots[0]?.startIso ?? null,
            },
          },
          ...prev.slice(0, 5),
        ]);
      } catch (err) {
        setStatusBanner({
          kind: "error",
          text: err instanceof Error ? err.message : "Could not analyze slots",
        });
      } finally {
        setIsLoading(false);
      }
    },
    [
      query,
      selectedEventTypeId,
      selectedHostIds,
      durationMinutes,
      bufferMinutes,
      startDateIso,
      attendeeTimeZone,
      requestHeaders,
    ],
  );

  const handlePromptSubmit = async (promptText?: string) => {
    const nextQuery = promptText ?? query;
    if (promptText !== undefined) setQuery(promptText);
    await runAnalysis({ queryText: nextQuery, hostIds: [] });
  };

  const handleEventTypeChange = async (nextId: number) => {
    setSelectedEventTypeId(nextId);
    const matched = eventTypes.find((e) => e.id === nextId);
    const nextHosts = matched ? matched.hosts.map((h) => h.id) : [];
    setSelectedHostIds(nextHosts);
    await runAnalysis({ eventTypeId: nextId, hostIds: nextHosts });
  };

  const handleToggleHost = async (hostId: number) => {
    const exists = selectedHostIds.includes(hostId);
    const nextIds = exists
      ? selectedHostIds.filter((id) => id !== hostId)
      : [...selectedHostIds, hostId];
    if (nextIds.length === 0) return;
    setSelectedHostIds(nextIds);
    await runAnalysis({ hostIds: nextIds });
  };

  const handleHoldSlot = async (slot: EvaluatedSlotDto) => {
    setIsLoading(true);
    setStatusBanner(null);
    try {
      const payload = {
        eventTypeId: selectedEventTypeId,
        slotStart: slot.startIso,
        slotDuration: durationMinutes,
        reservationDuration: 5,
      };
      const res = await fetch("/api/scheduling/reservations", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.error?.message ?? "Failed to reserve slot");
      }
      const reservation = json.data as SlotReservationDto;
      setActiveHold(reservation);
      setBookingSlot(slot);
      setStatusBanner({
        kind: "info",
        text: `5-minute hold active (${reservation.uid}). Complete booking before timer expires.`,
      });
      setMcpLog((prev) => [
        { method: "tools/call: hold_slot", payload, response: reservation },
        ...prev.slice(0, 5),
      ]);
      await runAnalysis();
    } catch (err) {
      setStatusBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to hold slot",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingSlot) return;

    setIsLoading(true);
    setStatusBanner(null);
    try {
      const payload = {
        eventTypeId: selectedEventTypeId,
        start: bookingSlot.startIso,
        lengthInMinutes: durationMinutes,
        attendee: {
          name: attendeeName,
          email: attendeeEmail,
          timeZone: attendeeTimeZone,
        },
        reservationUid:
          activeHold && activeHold.slotStart === bookingSlot.startIso ? activeHold.uid : undefined,
      };

      const res = await fetch("/api/scheduling/bookings", {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.error?.message ?? "Failed to confirm booking");
      }
      const created = json.data as BookingDto;
      setActiveHold(null);
      setBookingSlot(null);
      setRightTab("bookings");
      setStatusBanner({
        kind: "info",
        text: `Booking confirmed (${created.uid}) for ${formatHostLocalRange(created.start, created.end, attendeeTimeZone)}`,
      });
      setMcpLog((prev) => [
        { method: "tools/call: create_booking", payload, response: created },
        ...prev.slice(0, 5),
      ]);
      await runAnalysis();
    } catch (err) {
      setStatusBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Booking failed",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleReschedule = async (booking: BookingDto, offsetMinutes: number) => {
    setIsLoading(true);
    setStatusBanner(null);
    try {
      const nextStart = new Date(Date.parse(booking.start) + offsetMinutes * 60_000).toISOString();
      const res = await fetch(`/api/scheduling/bookings/${booking.uid}/reschedule`, {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          start: nextStart,
          reason: `Shifted by +${offsetMinutes}m via SlotPilot`,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.error?.message ?? "Failed to reschedule booking");
      }
      setStatusBanner({
        kind: "info",
        text: `Rescheduled ${booking.uid} to ${formatInTimeZone(new Date(nextStart), attendeeTimeZone, "MMM d, HH:mm")}`,
      });
      await runAnalysis();
    } catch (err) {
      setStatusBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Reschedule failed",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel = async (booking: BookingDto) => {
    setIsLoading(true);
    setStatusBanner(null);
    try {
      const res = await fetch(`/api/scheduling/bookings/${booking.uid}/cancel`, {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({ reason: "Cancelled in SlotPilot workbench" }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.error?.message ?? "Failed to cancel booking");
      }
      setStatusBanner({
        kind: "info",
        text: `Cancelled ${booking.uid}; host busy blocks freed.`,
      });
      await runAnalysis();
    } catch (err) {
      setStatusBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Cancel failed",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplyApiKey = async () => {
    const trimmed = apiKeyInput.trim();
    setActiveApiKey(trimmed);
    setShowApiKeyDrawer(false);
    setIsLoading(true);
    setStatusBanner(null);
    try {
      const headers: Record<string, string> = {};
      if (trimmed) headers["x-cal-api-key"] = trimmed;
      const res = await fetch(`/api/scheduling/event-types?baseDateIso=${startDateIso}`, {
        headers,
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.error?.message ?? "Failed to connect with API key");
      }
      const nextTypes = json.data.eventTypes as EventTypeDto[];
      setEventTypes(nextTypes);
      if (nextTypes[0]) {
        setSelectedEventTypeId(nextTypes[0].id);
        setSelectedHostIds(nextTypes[0].hosts.map((h) => h.id));
        await runAnalysis({
          eventTypeId: nextTypes[0].id,
          hostIds: nextTypes[0].hosts.map((h) => h.id),
        });
      }
    } catch (err) {
      setActiveApiKey("");
      setStatusBanner({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Invalid Cal.com API key; reverted to Sandbox mode.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const holdTimerLabel = `${Math.floor(holdSecondsLeft / 60)}:${String(holdSecondsLeft % 60).padStart(2, "0")}`;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Top Navigation */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-solid)] text-[var(--brand-ink)]">
              <CalendarCheck2 className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight">SlotPilot</h1>
              <p className="text-xs text-[var(--ink-secondary)]">
                Multi-timezone availability &amp; conflict debugger on Cal.com API v2
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium"
              data-testid="mode-indicator"
            >
              {analysis.mode === "cal_api_v2" ? "Live Cal.com API v2" : "Deterministic Sandbox"}
            </span>

            <select
              aria-label="Event Type"
              value={selectedEventTypeId}
              onChange={(e) => handleEventTypeChange(Number(e.target.value))}
              className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium"
            >
              {eventTypes.map((et) => (
                <option key={et.id} value={et.id}>
                  {et.title} ({et.schedulingMode === "round_robin" ? "Round-Robin" : "Collective"})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowApiKeyDrawer((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium hover:border-[var(--border-strong)]"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {activeApiKey ? "API Key Active" : "Connect Cal API v2"}
            </button>
          </div>
        </div>

        {showApiKeyDrawer && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-6 py-3">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-3">
              <label
                htmlFor="cal-api-key"
                className="text-xs font-medium text-[var(--ink-secondary)]"
              >
                Optional Cal.com v2 Key (kept only in memory for this session):
              </label>
              <input
                id="cal-api-key"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="cal_live_..."
                className="h-8 w-72 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
              />
              <button
                type="button"
                onClick={handleApplyApiKey}
                className="h-8 rounded-md bg-[var(--brand-solid)] px-3 text-xs font-medium text-[var(--brand-ink)]"
              >
                Apply
              </button>
              {activeApiKey && (
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyInput("");
                    setActiveApiKey("");
                    setShowApiKeyDrawer(false);
                    void runAnalysis();
                  }}
                  className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium"
                >
                  Switch to Sandbox
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1360px] px-6 py-6">
        {/* Natural Language Copilot & Constraints Bar */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handlePromptSubmit();
            }}
            className="flex flex-col gap-3 lg:flex-row lg:items-center"
          >
            <div className="relative flex-1">
              <Sparkles className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--ink-muted)]" />
              <input
                aria-label="Natural language scheduling query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask: Find 30m across IST, London & Berlin with 15m buffer — or Why wasn't Marcus free?"
                className="h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-4 pl-9 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                <span>Date</span>
                <input
                  aria-label="Start date"
                  type="date"
                  value={startDateIso}
                  onChange={(e) => setStartDateIso(e.target.value)}
                  className="h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
                />
              </label>

              <select
                aria-label="Duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium"
              >
                {[15, 30, 45, 60].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>

              <select
                aria-label="Buffer"
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(Number(e.target.value))}
                className="h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium"
              >
                {[0, 10, 15, 30].map((b) => (
                  <option key={b} value={b}>
                    {b}m buffer
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--brand-solid)] px-4 text-xs font-semibold text-[var(--brand-ink)] disabled:opacity-60"
              >
                <Search className="h-3.5 w-3.5" />
                {isLoading ? "Evaluating..." : "Analyze Slots"}
              </button>
            </div>
          </form>

          {/* Sample prompt chips + Host toggles */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-[var(--ink-muted)]">Try:</span>
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void handlePromptSubmit(sample)}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                >
                  {sample}
                </button>
              ))}
            </div>

            {currentEventType && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                {currentEventType.hosts.map((host) => {
                  const active = selectedHostIds.includes(host.id);
                  return (
                    <button
                      key={host.id}
                      type="button"
                      onClick={() => void handleToggleHost(host.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        active
                          ? "border-[var(--brand-solid)] bg-[var(--brand-solid)] text-[var(--brand-ink)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {host.name.split(" ")[0]} · {host.timeZone.split("/")[1]?.replace("_", " ")}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Status / Active Hold Banner */}
        {(statusBanner || activeHold) && (
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
              statusBanner?.kind === "error"
                ? "border-[var(--status-block-ink)] bg-[var(--status-block-bg)] text-[var(--status-block-ink)]"
                : "border-[var(--status-hold-ink)] bg-[var(--status-hold-bg)] text-[var(--status-hold-ink)]"
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              <Lock className="h-3.5 w-3.5" />
              <span>
                {statusBanner?.text ??
                  `5-minute hold active (${activeHold?.uid}) — ${format(new Date(activeHold?.slotStart ?? Date.now()), "MMM d, HH:mm")}`}
              </span>
            </div>
            {activeHold && (
              <span className="font-[family-name:var(--font-mono)] font-semibold">
                TTL {holdTimerLabel}
              </span>
            )}
          </div>
        )}

        {/* Metrics Summary Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Evaluated:{" "}
              <strong className="font-[family-name:var(--font-mono)] text-[var(--ink-primary)]">
                {analysis.stats.totalSlotsEvaluated}
              </strong>{" "}
              slots
            </span>
            <span>
              Open:{" "}
              <strong className="font-[family-name:var(--font-mono)] text-[var(--status-open-ink)]">
                {analysis.stats.openCount}
              </strong>
            </span>
            <span>
              Blocked:{" "}
              <strong className="font-[family-name:var(--font-mono)] text-[var(--status-block-ink)]">
                {analysis.stats.blockedCount}
              </strong>
            </span>
            <span>
              Compute:{" "}
              <strong className="font-[family-name:var(--font-mono)] text-[var(--ink-primary)]">
                {analysis.stats.computeTimeMs} ms
              </strong>{" "}
              (O(n log n) sweep)
            </span>
          </div>
          {analysis.intent && (
            <span className="text-[var(--ink-secondary)]">{analysis.intent.summary}</span>
          )}
        </div>

        {/* Main 2-Column Workbench */}
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Optimal Open Windows + Booking Form */}
          <section className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <h2 className="text-sm font-semibold">Ranked Available Windows</h2>
                <span className="text-xs text-[var(--ink-secondary)]">
                  Sorted by cross-timezone fairness score
                </span>
              </div>

              {analysis.topOpenSlots.length === 0 ? (
                <div className="p-6 text-sm text-[var(--ink-secondary)]">
                  No open windows matched all hosts and buffers in this 3-day range. Inspect the
                  Conflict Trace panel on the right to see exact blockers or relax buffer/host
                  filters.
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {analysis.topOpenSlots.map((slot) => {
                    const isSelected = bookingSlot?.startIso === slot.startIso;
                    const isHeld = activeHold?.slotStart === slot.startIso;
                    return (
                      <li key={slot.startIso} className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <Clock className="h-4 w-4 text-[var(--ink-secondary)]" />
                              <span className="font-[family-name:var(--font-mono)] text-sm font-semibold">
                                {formatHostLocalRange(slot.startIso, slot.endIso, attendeeTimeZone)}
                              </span>
                              <span className="text-xs text-[var(--ink-muted)]">
                                ({attendeeTimeZone})
                              </span>
                              <span className="rounded bg-[var(--status-open-bg)] px-2 py-0.5 font-[family-name:var(--font-mono)] text-xs font-medium text-[var(--status-open-ink)]">
                                Score {slot.fairnessScore}/100
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap gap-2">
                              {slot.hostLocalTimes.map((hl) => (
                                <span
                                  key={hl.hostId}
                                  className={`rounded border px-2 py-0.5 text-xs ${
                                    hl.comfort === "ideal"
                                      ? "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
                                      : hl.comfort === "stretch"
                                        ? "border-[var(--status-warn-ink)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn-ink)]"
                                        : "border-[var(--status-block-ink)]/30 bg-[var(--status-block-bg)] text-[var(--status-block-ink)]"
                                  }`}
                                >
                                  {hl.hostName.split(" ")[0]}: {hl.localLabel}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleHoldSlot(slot)}
                              disabled={isLoading || isHeld}
                              className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium hover:border-[var(--border-strong)] disabled:opacity-50"
                            >
                              {isHeld ? `Held (${holdTimerLabel})` : "Hold 5m"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setBookingSlot(isSelected ? null : slot)}
                              className="h-8 rounded-md bg-[var(--brand-solid)] px-3 text-xs font-medium text-[var(--brand-ink)]"
                            >
                              {isSelected ? "Close" : "Book"}
                            </button>
                          </div>
                        </div>

                        {isSelected && (
                          <form
                            onSubmit={handleConfirmBooking}
                            className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-3"
                          >
                            <input
                              aria-label="Attendee name"
                              required
                              value={attendeeName}
                              onChange={(e) => setAttendeeName(e.target.value)}
                              placeholder="Attendee name"
                              className="h-9 rounded-md border border-[var(--border-subtle)] px-2.5 text-xs"
                            />
                            <input
                              aria-label="Attendee email"
                              required
                              type="email"
                              value={attendeeEmail}
                              onChange={(e) => setAttendeeEmail(e.target.value)}
                              placeholder="name@company.com"
                              className="h-9 rounded-md border border-[var(--border-subtle)] px-2.5 text-xs"
                            />
                            <div className="flex gap-2">
                              <select
                                aria-label="Attendee timezone"
                                value={attendeeTimeZone}
                                onChange={(e) => setAttendeeTimeZone(e.target.value)}
                                className="h-9 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                              >
                                <option value="Asia/Kolkata">Asia/Kolkata</option>
                                <option value="Europe/London">Europe/London</option>
                                <option value="America/New_York">America/New_York</option>
                                <option value="Europe/Berlin">Europe/Berlin</option>
                                <option value="UTC">UTC</option>
                              </select>
                              <button
                                type="submit"
                                disabled={isLoading}
                                className="h-9 rounded-md bg-[var(--brand-solid)] px-3 text-xs font-semibold text-[var(--brand-ink)]"
                              >
                                Confirm
                              </button>
                            </div>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Right Column: Conflict Debugger, Bookings Lifecycle, MCP JSON-RPC */}
          <aside className="lg:col-span-5">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex border-b border-[var(--border-subtle)]">
                {(
                  [
                    {
                      id: "conflicts",
                      label: `Conflict Trace (${analysis.conflictHighlights.length})`,
                    },
                    { id: "bookings", label: `Bookings (${bookings.length})` },
                    { id: "mcp", label: "MCP Trace" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightTab(tab.id)}
                    className={`flex-1 border-b-2 px-3 py-3 text-xs font-semibold ${
                      rightTab === tab.id
                        ? "border-[var(--brand-solid)] text-[var(--ink-primary)]"
                        : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {rightTab === "conflicts" && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {analysis.conflictHighlights.length === 0 ? (
                    <p className="p-4 text-xs text-[var(--ink-secondary)]">
                      No active calendar, buffer, OOO, or daily-cap conflicts in this window.
                    </p>
                  ) : (
                    analysis.conflictHighlights.map((slot) => (
                      <div key={slot.startIso} className="p-4">
                        <div className="flex items-center justify-between">
                          <span className="font-[family-name:var(--font-mono)] text-xs font-semibold">
                            {formatHostLocalRange(slot.startIso, slot.endIso, attendeeTimeZone)}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--status-block-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-block-ink)]">
                            <AlertTriangle className="h-3 w-3" />
                            Blocked
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1.5">
                          {slot.conflicts.map((conflict) => (
                            <li
                              key={`${slot.startIso}-${conflict.hostId}-${conflict.code}`}
                              className="flex items-start gap-2 text-xs text-[var(--ink-secondary)]"
                            >
                              <span className="mt-0.5 shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[11px] font-medium text-[var(--ink-primary)]">
                                {conflictBadgeLabel(conflict.code)}
                              </span>
                              <span>
                                <strong className="font-medium text-[var(--ink-primary)]">
                                  {conflict.hostName}:
                                </strong>{" "}
                                {conflict.summary}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  )}
                </div>
              )}

              {rightTab === "bookings" && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {bookings.length === 0 ? (
                    <p className="p-4 text-xs text-[var(--ink-secondary)]">No bookings yet.</p>
                  ) : (
                    bookings.map((b) => (
                      <div key={b.uid} className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold">{b.title}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[11px] font-medium ${
                                  b.status === "cancelled"
                                    ? "bg-[var(--status-block-bg)] text-[var(--status-block-ink)]"
                                    : "bg-[var(--status-open-bg)] text-[var(--status-open-ink)]"
                                }`}
                              >
                                {b.status}
                              </span>
                            </div>
                            <p className="mt-1 font-[family-name:var(--font-mono)] text-xs text-[var(--ink-secondary)]">
                              {formatHostLocalRange(b.start, b.end, attendeeTimeZone)} · {b.uid}
                            </p>
                            <p className="mt-1 text-xs text-[var(--ink-muted)]">
                              Attendee: {b.attendees[0]?.name} ({b.attendees[0]?.email})
                            </p>
                          </div>
                        </div>

                        {b.status !== "cancelled" && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => void handleReschedule(b, 30)}
                              className="h-7 rounded border border-[var(--border-subtle)] px-2.5 text-xs font-medium hover:border-[var(--border-strong)]"
                            >
                              Reschedule +30m
                            </button>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => void handleCancel(b)}
                              className="inline-flex h-7 items-center gap-1 rounded border border-[var(--status-block-ink)]/30 px-2.5 text-xs font-medium text-[var(--status-block-ink)]"
                            >
                              <XCircle className="h-3 w-3" />
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {rightTab === "mcp" && (
                <div className="space-y-3 p-4">
                  <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                      <Terminal className="h-3.5 w-3.5" />
                      Endpoint:{" "}
                      <code className="font-[family-name:var(--font-mono)]">/api/mcp</code>
                    </span>
                    <span>JSON-RPC 2.0</span>
                  </div>
                  {mcpLog.length === 0 ? (
                    <p className="text-xs text-[var(--ink-secondary)]">
                      Run an analysis, hold, or booking to inspect live MCP tool invocations.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {mcpLog.map((entry, idx) => (
                        <div
                          key={`${entry.method}-${idx}`}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5"
                        >
                          <div className="font-[family-name:var(--font-mono)] text-xs font-semibold">
                            {entry.method}
                          </div>
                          <pre className="mt-1.5 max-h-36 overflow-auto font-[family-name:var(--font-mono)] text-[11px] text-[var(--ink-secondary)]">
                            {JSON.stringify(
                              { params: entry.payload, result: entry.response },
                              null,
                              2,
                            )}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
