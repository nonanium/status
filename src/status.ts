export type ServiceStatus =
  "online" | "offline" | "timed_out" | "http_error" | "http3_error";

export type Service = {
  id: string;
  name: string;
  url: string;
  status: ServiceStatus;
  statusCode: number | null;
  latencyMs: number;
  error: string | null;
  history: {
    since: string;
    days: { date: string; checks: number; failed: number }[];
  };
};

export type Category = {
  id: string;
  name: string;
  services: Service[];
};

export type Incident = {
  title: string;
  message: string;
  severity: "minor" | "major" | "critical";
  createdAt: string;
  resolvedAt: string | null;
};

export type Snapshot = {
  categories: Category[];
  incidents: Incident[];
  generatedAt: string;
};
