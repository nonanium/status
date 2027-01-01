import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  CircleHelp,
  ExternalLink,
  LoaderCircle,
  Unplug,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
} from "@nonanium/ui";

import { History, historyDates } from "./components/History";
import { ThemeToggle } from "./components/ThemeToggle";
import type { Category, Incident, Service, ServiceStatus } from "./status";
import { useStatus } from "./use-status";
import { formatTime } from "./utils";

const channels = ["Stable", "Canary", "Dev"];
const compactHistory = "(width < 52rem)";
const labels: Record<ServiceStatus, string> = {
  online: "Online",
  offline: "Offline",
  timed_out: "Timed out",
  http_error: "HTTP error",
  http3_error: "HTTP/3 error",
};

export function App() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="relative mx-auto max-w-224 px-5 pt-8 pb-12 sm:px-8! sm:pt-16!">
        <ThemeToggle className="absolute top-8 right-3 sm:top-16! sm:right-6!" />
        <Home />
      </div>
    </div>
  );
}

function Home() {
  const { snapshot, current, failed } = useStatus();
  const active =
    snapshot?.incidents.filter((incident) => !incident.resolvedAt) ?? [];
  const past =
    snapshot?.incidents
      .filter((incident) => incident.resolvedAt)
      .toReversed() ?? [];

  const today = snapshot?.generatedAt.slice(0, 10);
  const dates = useMemo(() => (today ? historyDates(today) : []), [today]);
  const [compact, setCompact] = useState(
    () => window.matchMedia(compactHistory).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(compactHistory);
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const recentDates = useMemo(() => dates.slice(-30), [dates]);
  const categories = snapshot?.categories.filter(
    (category) => category.services.length,
  );

  return (
    <>
      <HelpMenu />
      <main className="overview flex flex-col gap-6 [overflow-wrap:anywhere]">
        {!current && (
          <div
            className={cn("connection", !snapshot && !failed && "connecting")}
          >
            {snapshot || failed ? (
              <Unplug />
            ) : (
              <LoaderCircle className="animate-spin" />
            )}
            {snapshot
              ? `New checks are delayed. Showing checks from ${formatTime(snapshot.generatedAt)}.`
              : failed
                ? "Can’t load checks. Retrying…"
                : "Loading…"}
          </div>
        )}
        {active.map((incident) => (
          <IncidentNote
            key={incident.createdAt + incident.title}
            incident={incident}
          />
        ))}
        {categories?.length === 0 && <p>No services configured</p>}
        {categories?.map((category) => (
          <ServiceGroup
            key={category.id}
            category={category}
            compact={compact}
            dates={dates}
            recentDates={recentDates}
          />
        ))}
        <section className="flex items-start gap-3 text-sm leading-6 text-muted-foreground">
          <CalendarClock className="mt-0.5 size-5 shrink-0" />
          <p>
            <span className="mr-3 block font-medium text-foreground sm:inline!">
              Weekly maintenance
            </span>
            Sundays, 18:00 to midnight (Berlin)
          </p>
        </section>
        {past.length > 0 && (
          <details className="group">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
              Past incidents
              <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            {past.map((incident) => (
              <IncidentNote
                key={incident.createdAt + incident.title}
                incident={incident}
              />
            ))}
          </details>
        )}
      </main>
    </>
  );
}

function HelpMenu() {
  const link =
    "block rounded-md px-1 py-3 text-base hover:bg-muted sm:px-3! sm:py-2! sm:text-sm!";
  return (
    <Popover>
      <PopoverTrigger className="absolute top-8 right-12 flex h-8 cursor-pointer items-center gap-1.5 px-2 text-sm text-muted-foreground hover:text-foreground sm:top-16! sm:right-16!">
        <span className="hidden sm:inline!">Help &amp; legal</span>
        <ChevronDown className="hidden size-4 sm:block!" />
        <CircleHelp className="size-4 sm:hidden!" />
      </PopoverTrigger>
      <PopoverContent align="end" className="sm:w-52! sm:p-1.5!">
        <nav>
          <a className={link} href="mailto:contact@nonanium.net">
            Contact
          </a>
          <a className={link} href="mailto:security@nonanium.net">
            Report a security issue
          </a>
          <a
            className={link}
            href="https://legal.nonanium.net/nonanium/privacy-policy"
          >
            Privacy policy
          </a>
        </nav>
      </PopoverContent>
    </Popover>
  );
}

const byId = new Intl.Collator(undefined, { numeric: true });

type Group = {
  channel: string;
  services: Service[];
};

function groupChecks(category: Category) {
  const general: Service[] = [];
  const branches = channels.map((channel) => ({
    channel,
    groups: new Map<string, Group>(),
  }));

  for (const service of category.services) {
    const match =
      category.id === "tensamin" &&
      /^tensamin-(stable|canary|dev)-(.+?)(?:-\d+)?$/.exec(service.id);
    if (!match) {
      general.push(service);
      continue;
    }
    const [, channel, type] = match;
    const branch = branches.find((b) => b.channel.toLowerCase() === channel)!;

    if (!branch.groups.has(type))
      branch.groups.set(type, { channel: branch.channel, services: [] });
    branch.groups.get(type)!.services.push(service);
  }
  for (const { groups } of branches) {
    for (const group of groups.values())
      group.services.sort((a, b) => byId.compare(a.id, b.id));
  }
  return {
    general,
    branches: branches.filter((b) => b.groups.size),
  };
}

function failed(service: Service) {
  return service.status !== "online";
}

function stateOf(services: Service[], current: boolean) {
  if (!current) return "stale";
  return services.some(failed) ? "failed" : "online";
}

function statusLabel({ status, statusCode }: Service) {
  return status === "http_error" && statusCode
    ? `HTTP ${statusCode}`
    : labels[status];
}

function groupName(group: Group) {
  return group.services[0].name.replace(/\s+#?\d+$/, "");
}

function ServiceGroup({
  category,
  compact,
  dates,
  recentDates,
}: {
  category: Category;
  compact: boolean;
  dates: string[];
  recentDates: string[];
}) {
  const { general, branches } = groupChecks(category);
  const [selected, setSelected] = useState<string>();
  const [browsing, setBrowsing] = useState(false);
  const [query, setQuery] = useState("");
  const [showing, setShowing] = useState(false);
  const group = selected
    ? branches
        .flatMap((b) => [...b.groups.values()])
        .find((g) => g.services.some((s) => s.id === selected))
    : undefined;
  const service = selected && category.services.find((s) => s.id === selected);
  const multiple = group && group.services.length > 1;
  const context = group ? `${category.name} ${group.channel}` : category.name;
  function open(id: string) {
    setQuery("");
    setBrowsing(true);
    setSelected(id);
    setShowing(true);
  }
  return (
    <section>
      <h2 className="mb-2 font-display text-2xl leading-8 font-medium">
        {category.name}
      </h2>
      <Dialog
        open={showing}
        onOpenChange={setShowing}
        onOpenChangeComplete={(value) => {
          if (!value) setSelected(undefined);
        }}
      >
        {general.map((service) => (
          <ServiceCheck
            key={service.id}
            services={[service]}
            dates={compact ? recentDates : dates}
            open={open}
          />
        ))}
        {branches.map(({ channel, groups }) => (
          <section className="channel" key={channel}>
            <h3>{channel}</h3>
            {[...groups.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([type, group]) => (
                <ServiceCheck
                  key={type}
                  services={group.services}
                  name={groupName(group)}
                  dates={compact ? recentDates : dates}
                  open={open}
                />
              ))}
          </section>
        ))}
        {service && (
          <DialogContent className="details sm:max-w-md! [overflow-wrap:anywhere]">
            {multiple && browsing ? (
              <Instances
                dates={recentDates}
                group={group}
                context={context}
                query={query}
                setQuery={setQuery}
                select={(id) => {
                  setSelected(id);
                  setBrowsing(false);
                }}
              />
            ) : (
              <ServiceDetail
                dates={dates}
                service={service}
                context={context}
                back={multiple && (() => setBrowsing(true))}
              />
            )}
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

function ServiceCheck({
  services,
  name,
  open,
  dates,
}: {
  services: Service[];
  name?: string;
  open: (id: string) => void;
  dates: string[];
}) {
  const { current } = useStatus();
  const first = services[0];
  const multiple = services.length > 1;
  const down = services.filter(failed);
  return (
    <div className={`service ${stateOf(services, current)}`}>
      <button className="check" onClick={() => open(first.id)}>
        <span className="name">
          {multiple ? name : first.name}
          {multiple && current && down.length > 0 && (
            <small>
              {down
                .slice(0, 3)
                .map((s) => {
                  const number = /-(\d+)$/.exec(s.id)?.[1];
                  return number ? `#${number}` : s.name;
                })
                .join(" ")}
              {down.length > 3 && ` +${down.length - 3}`}
            </small>
          )}
        </span>
      </button>
      <History dates={dates} services={services} />
    </div>
  );
}

function Instances({
  dates,
  group,
  context,
  query,
  setQuery,
  select,
}: {
  dates: string[];
  group: Group;
  context: string;
  query: string;
  setQuery: (query: string) => void;
  select: (id: string) => void;
}) {
  const { current } = useStatus();
  const [limit, setLimit] = useState(20);
  const term = query.trim().toLowerCase().replace(/^#/, "");

  const matches = group.services.filter(
    (s) => s.name.toLowerCase().includes(term) || s.id.includes(term),
  );
  const sorted = matches.sort((a, b) => Number(failed(b)) - Number(failed(a)));
  const down = group.services.filter(failed).length;
  return (
    <>
      <DialogHeader className={stateOf(group.services, current)}>
        <DialogTitle>
          <span className="name">{groupName(group)}</span>
        </DialogTitle>
        <DialogDescription className="flex flex-wrap gap-x-3">
          <span>{context}</span>
          <span>
            {!current && "Last known: "}
            {down > 0
              ? `${down} of ${group.services.length} down`
              : `${group.services.length} online`}
          </span>
        </DialogDescription>
      </DialogHeader>
      <Input
        type="search"
        placeholder="Find by name or number"
        value={query}
        className="h-11!"
        onChange={(event) => {
          setLimit(20);
          setQuery(event.target.value);
        }}
      />
      <div
        key={term}
        className="instances h-[min(45dvh,23rem)] overflow-y-auto"
      >
        {sorted.slice(0, limit).map((s) => (
          <ServiceCheck key={s.id} dates={dates} services={[s]} open={select} />
        ))}
        {sorted.length > limit && (
          <Button variant="ghost" onClick={() => setLimit(limit + 20)}>
            Show more
          </Button>
        )}
        {!matches.length && (
          <p className="col-span-full py-4 text-center text-muted-foreground">
            No matching instances
          </p>
        )}
      </div>
    </>
  );
}

function ServiceDetail({
  dates,
  service,
  context,
  back,
}: {
  dates: string[];
  service: Service;
  context: string;
  back?: false | (() => void);
}) {
  const { current } = useStatus();
  const { error, latencyMs, status, url } = service;
  const label = statusLabel(service);
  return (
    <>
      <DialogHeader className={stateOf([service], current)}>
        <DialogTitle className="flex items-center gap-1">
          {back && (
            <Button
              variant="ghost"
              size="icon"
              className="-my-2 -ml-2"
              onClick={back}
            >
              <ChevronLeft />
            </Button>
          )}
          <span className="name">{service.name}</span>
        </DialogTitle>
        <DialogDescription className="flex flex-wrap gap-x-3">
          <span>{context}</span>
          <span>
            {!current && "Last known: "}
            {label}
          </span>
          {status === "online" && <span>{latencyMs} ms</span>}
        </DialogDescription>
      </DialogHeader>
      <History services={[service]} dates={dates} full />
      {error && error !== label && <p>{error}</p>}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="flex w-fit items-center gap-2 text-muted-foreground hover:text-foreground"
      >
        {new URL(url).host}
        <ExternalLink className="size-3.5 shrink-0" />
      </a>
    </>
  );
}

function IncidentNote({ incident }: { incident: Incident }) {
  return (
    <article
      className={cn(
        "border-l-2 pl-4",
        incident.resolvedAt ? "mt-6" : "active-incident",
      )}
    >
      <h2 className="text-lg font-semibold">{incident.title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        <span className="capitalize">{incident.severity}</span> incident{" "}
        {incident.resolvedAt ? "resolved" : "started"}{" "}
        {formatTime(incident.resolvedAt ?? incident.createdAt)}
      </p>
      <p className="mt-2 max-w-prose whitespace-pre-wrap">{incident.message}</p>
    </article>
  );
}
