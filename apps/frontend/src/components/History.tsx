import { useEffect, useMemo, useRef, useState } from "react";
import type { Service } from "../status";

export function historyDates(date: string) {
  const today = Date.parse(date);
  return Array.from({ length: 90 }, (_, i) =>
    new Date(today - (89 - i) * 86400000).toISOString().slice(0, 10),
  );
}

function summarize(services: Service[], dates: string[]) {
  const days = dates.map((date) => ({
    date,
    reporting: 0,
    affected: 0,
    loss: 0,
    worst: 0,
    failed: 0,
    checks: 0,
  }));
  for (const { history } of services) {
    if (!history.since) continue;
    let index = 0;
    for (const day of days) {
      if (day.date < history.since) continue;
      while (history.days[index]?.date < day.date) index++;
      const entry = history.days[index];
      if (entry?.date === day.date) {
        if (!entry.checks) continue;
        const loss = entry.failed / entry.checks;
        day.loss += loss;
        day.worst = Math.max(day.worst, loss);
        day.failed += entry.failed;
        day.checks += entry.checks;
        if (entry.failed) day.affected++;
      }
      day.reporting++;
    }
  }
  return days;
}

type Day = ReturnType<typeof summarize>[number];
function severity(day: Day) {
  if (!day.reporting) return "empty";
  const share = day.loss / day.reporting;
  if (share >= 0.25) return "major";
  if (
    share >= 0.01 ||
    day.worst >= 0.25 ||
    (day.reporting > 1 && day.affected >= day.reporting / 2)
  )
    return "partial";
  return share > 0 ? "brief" : "clean";
}
const dateFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
function percent(loss: number) {
  if (!loss) return "100%";
  return loss < 0.0001 ? ">99.99%" : `${(100 - loss * 100).toFixed(2)}%`;
}

function description(day: Day, count: number) {
  if (!day.reporting) return "No data";
  const summary = `${percent(day.loss / day.reporting)} uptime`;
  if (count === 1)
    return day.failed
      ? `${summary}, ${day.failed} of ${day.checks} checks failed`
      : summary;
  return `${summary}, ${day.affected} of ${day.reporting} affected${day.reporting < count ? `, ${count - day.reporting} without data` : ""}`;
}

export function History({
  services,
  dates,
  full = false,
}: {
  services: Service[];
  dates: string[];
  full?: boolean;
}) {
  const days = useMemo(() => summarize(services, dates), [services, dates]);
  const track = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<{ index: number; x: number }>();
  const active = selected && days[selected.index];
  const reported = days.filter((day) => day.reporting);
  const average =
    reported.reduce((sum, day) => sum + day.loss / day.reporting, 0) /
    reported.length;
  const inspecting = selected !== undefined;

  // iOS Safari does not blur a button when the page around it is tapped.
  useEffect(() => {
    if (!inspecting) return;
    function clear(event: PointerEvent) {
      if (!track.current?.contains(event.target as Node))
        setSelected(undefined);
    }
    document.addEventListener("pointerdown", clear);
    return () => document.removeEventListener("pointerdown", clear);
  }, [inspecting]);

  function inspect(event: React.PointerEvent<HTMLButtonElement>) {
    const slice = document.elementFromPoint(event.clientX, event.clientY);
    const index = slice?.getAttribute("data-index");
    if (index == null || !event.currentTarget.contains(slice)) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setSelected({
      index: Number(index),
      x: ((event.clientX - left) / width) * 100,
    });
  }
  return (
    <div className={full ? "history full" : "history"}>
      <button
        ref={track}
        type="button"
        className="track"
        onPointerDown={(event) => {
          event.currentTarget.focus();
          inspect(event);
        }}
        onPointerMove={inspect}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setSelected(undefined);
        }}
        onPointerCancel={() => setSelected(undefined)}
        onBlur={() => setSelected(undefined)}
      >
        {days.map((day, index) => (
          <span
            key={day.date}
            data-index={index}
            className={
              severity(day) + (selected?.index === index ? " inspecting" : "")
            }
          />
        ))}
      </button>
      {full ? (
        <p className="mt-2 text-muted-foreground tabular-nums">
          {active
            ? `${dateFormat.format(new Date(active.date))}: ${description(active, services.length)}`
            : reported.length
              ? `${percent(average)} uptime over ${reported.length} ${reported.length === 1 ? "day" : "days"}`
              : "No data yet"}
        </p>
      ) : (
        active && (
          <div
            className="readout"
            style={{ left: `${selected.x}%`, translate: `-${selected.x}%` }}
          >
            <strong>{dateFormat.format(new Date(active.date))}</strong>{" "}
            {description(active, services.length)}
          </div>
        )
      )}
    </div>
  );
}
