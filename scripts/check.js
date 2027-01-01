import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const dayMs = 86_400_000;
const [configFile, output] = process.argv.slice(2);
const networkChecks = new Map();
if (!configFile || !output)
  throw new Error("Usage: node scripts/check.js status.yaml status.json");

const { categories, incidents } = await readConfig();
const now = new Date();
const today = now.toISOString().slice(0, 10);
const oldest = isoDay(Date.parse(today) - 89 * dayMs);
const histories = readHistories();

const checkedCategories = await Promise.all(
  categories.map(async ({ id, name, services }) => ({
    id,
    name,
    services: await Promise.all(services.map(check)),
  })),
);
const retiredHistories = [...histories]
  .filter(([, history]) => history.days.at(-1).date >= oldest)
  .map(([id, history]) => ({ id, history }));

const snapshot = {
  categories: checkedCategories,
  incidents,
  generatedAt: now.toISOString(),
  retiredHistories,
};
writeFileSync(output, JSON.stringify(snapshot));

async function readConfig() {
  const { stdout } = await run("yq", [
    "eval-all",
    "--exit-status",
    "--output-format=json",
    '[.] | select(length == 1) | .[0] | select(([... | select(tag == "!!map") | keys | select(length != (unique | length))] | length) == 0)',
    "--",
    configFile,
  ]);
  const config = JSON.parse(stdout);
  const categoryIds = new Set();
  const serviceIds = new Set();

  function requireFields(entry, fields, otherFields) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error(`Expected a mapping, got ${JSON.stringify(entry)}`);
    for (const field of Object.keys(entry)) {
      if (!fields.includes(field) && !otherFields.includes(field))
        throw new Error(`Unknown field ${JSON.stringify(field)}`);
    }
    for (const field of fields) {
      if (typeof entry[field] !== "string" || !entry[field].trim())
        throw new Error(`Missing ${field} in ${JSON.stringify(entry)}`);
    }
  }
  function requireUniqueId(ids, id) {
    if (ids.has(id)) throw new Error(`Duplicate id ${JSON.stringify(id)}`);
    ids.add(id);
  }

  function timestamp(value) {
    const match =
      typeof value === "string" &&
      /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(
        value,
      );
    if (!match || !isDay(match[1]))
      throw new Error(`Invalid time ${JSON.stringify(value)}`);
    const date = new Date(match[2] ? value : `${value}Z`);
    if (Number.isNaN(date.getTime()))
      throw new Error(`Invalid time ${JSON.stringify(value)}`);
    return date.toISOString();
  }

  requireFields(config, [], ["categories", "incidents"]);
  if (!Array.isArray(config.categories))
    throw new Error("categories must be a list");
  if (config.incidents != null && !Array.isArray(config.incidents))
    throw new Error("incidents must be a list");

  for (const category of config.categories) {
    requireFields(category, ["id", "name"], ["services"]);
    requireUniqueId(categoryIds, category.id);
    if (!Array.isArray(category.services))
      throw new Error(
        `services must be a list in ${JSON.stringify(category.id)}`,
      );

    for (const service of category.services) {
      requireFields(service, ["id", "name", "url"], ["http3"]);
      requireUniqueId(serviceIds, service.id);
      if (service.http3 !== undefined && typeof service.http3 !== "boolean")
        throw new Error("http3 must be true or false");
      const url = new URL(service.url);
      if (
        !/^https?:\/\//i.test(service.url) ||
        url.username ||
        url.password ||
        (service.http3 && url.protocol !== "https:")
      )
        throw new Error(`Invalid probe URL for ${JSON.stringify(service.id)}`);
      service.url = url.href;
    }
  }

  const incidents = (config.incidents ?? [])
    .map((incident) => {
      requireFields(
        incident,
        ["title", "message", "severity", "started"],
        ["resolved"],
      );
      const { title, message, severity, started, resolved } = incident;
      if (!["minor", "major", "critical"].includes(severity))
        throw new Error(`Invalid severity ${JSON.stringify(severity)}`);
      const createdAt = timestamp(started);
      const resolvedAt = resolved === undefined ? null : timestamp(resolved);
      if (resolvedAt && Date.parse(resolvedAt) < Date.parse(createdAt))
        throw new Error("Incident resolved before it started");
      return { title, message, severity, createdAt, resolvedAt };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return { categories: config.categories, incidents };
}

function readHistories() {
  let contents;
  try {
    contents = readFileSync(output, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return new Map();
    throw error;
  }

  const { categories, retiredHistories = [] } = JSON.parse(contents);
  if (!Array.isArray(categories) || !Array.isArray(retiredHistories))
    throw new Error("Invalid previous snapshot");

  const histories = new Map();
  for (const { services } of [...categories, { services: retiredHistories }]) {
    if (!Array.isArray(services)) throw new Error("Invalid previous services");
    for (const { id, history } of services) {
      if (
        typeof id !== "string" ||
        histories.has(id) ||
        !isDay(history?.since) ||
        !Array.isArray(history.days) ||
        !history.days.at(-1)?.checks
      )
        throw new Error(`Invalid history for ${JSON.stringify(id)}`);
      let previousDay = "";
      for (const { date, checks, failed } of history.days) {
        if (
          !isDay(date) ||
          date < history.since ||
          date <= previousDay ||
          date > today ||
          !Number.isSafeInteger(checks) ||
          !Number.isSafeInteger(failed) ||
          failed < 0 ||
          failed > checks
        )
          throw new Error(`Invalid history day for ${JSON.stringify(id)}`);
        previousDay = date;
      }
      histories.set(id, history);
    }
  }
  return histories;
}

async function check({ id, name, url, http3 }) {
  let { result, network } = await probe(url, http3);
  if (result.status !== "online") {
    // One retry keeps a brief network problem on the runner out of the history.
    await sleep(5000);
    ({ result, network } = await probe(url, http3));
    if (network) await verifyNetwork(network);
  }
  console.log(
    JSON.stringify({ id, status: result.status, error: result.error }),
  );
  const history = record(histories.get(id), result.status !== "online");
  histories.delete(id);

  return {
    id,
    name,
    url,
    ...result,
    history,
  };
}

async function probe(url, http3) {
  const http = await request(url);
  const result = {
    status: "online",
    statusCode: http.statusCode,
    latencyMs: http.latencyMs,
    error: http.error,
  };
  if (http.error) {
    result.status = http.timedOut
      ? "timed_out"
      : http.statusCode
        ? "http_error"
        : "offline";
    return { result, network: http.code && new URL(url).protocol.slice(0, -1) };
  }
  if (!http3) return { result };

  const quic = await request(url, true);
  return {
    result: quic.error
      ? { ...result, status: "http3_error", error: `HTTP/3: ${quic.error}` }
      : { ...result, latencyMs: Math.max(http.latencyMs, quic.latencyMs) },
    network: quic.code && "http3",
  };
}

function verifyNetwork(protocol) {
  if (!networkChecks.has(protocol)) {
    const http3 = protocol === "http3";
    const url = http3
      ? "https://cloudflare-quic.com/"
      : `${protocol}://github.com/`;
    networkChecks.set(
      protocol,
      request(url, http3).then(({ error }) => {
        if (error)
          throw new Error(
            `Runner ${protocol} control request failed: ${error}`,
          );
      }),
    );
  }
  return networkChecks.get(protocol);
}

async function request(url, http3 = false) {
  const { code, stdout, stderr } = await run("curl", [
    "--disable",
    ...(http3 ? ["--http3-only", "--proto-redir", "=https"] : []),
    "--silent",
    "--show-error",
    "--globoff",
    "--noproxy",
    "*",
    "--head",
    "--request",
    "GET",
    "--location",
    "--max-redirs",
    "10",
    "--max-time",
    "15",
    "--proto",
    "=http,https",
    "--user-agent",
    "Nonanium-Status/0.1",
    "--output",
    "/dev/null",
    "--write-out",
    "%{http_code}\t%{time_total}\t%{http_version}",
    "--",
    url,
  ]).catch((error) => error);

  // Only endpoint and transport errors can become failed checks.
  if (
    code !== undefined &&
    ![6, 7, 8, 16, 28, 35, 47, 51, 52, 55, 56, 60, 92, 95, 96].includes(code)
  )
    throw new Error(`Cannot run curl: ${JSON.stringify(stderr || code)}`);

  const fields = /^(\d{3})\t(\d+(?:\.\d+)?)\t(0|1|1\.1|2|3)$/.exec(stdout);
  if (
    !fields ||
    (!code && (Number(fields[1]) < 100 || (http3 && fields[3] !== "3")))
  )
    throw new Error(`Invalid curl output: ${JSON.stringify(stdout)}`);
  const status = Number(fields[1]);
  let error = null;
  if (code)
    error =
      stderr.trim().replace(/^curl: \(\d+\) /, "") || `curl error ${code}`;
  else if (status < 200 || status >= 400) error = `HTTP ${status}`;

  return {
    code,
    statusCode: code ? null : status,
    latencyMs: Math.round(Number(fields[2]) * 1000),
    timedOut: code === 28,
    error,
  };
}

function record(history, failed) {
  if (!history)
    return {
      since: today,
      days: [{ date: today, checks: 1, failed: Number(failed) }],
    };

  // The last entry is always the last checked day. Other clean days are omitted.
  const last = history.days.at(-1);
  const days = history.days.filter(
    (day) =>
      day.date >= oldest && day.date < today && (day.failed || !day.checks),
  );
  for (
    let time = Math.max(Date.parse(last.date) + dayMs, Date.parse(oldest));
    time < Date.parse(today);
    time += dayMs
  ) {
    days.push({ date: isoDay(time), checks: 0, failed: 0 });
  }

  const current =
    last.date === today ? last : { date: today, checks: 0, failed: 0 };
  days.push({
    date: today,
    checks: current.checks + 1,
    failed: current.failed + Number(failed),
  });
  return { since: history.since, days };
}

function isoDay(time) {
  return new Date(time).toISOString().slice(0, 10);
}

function isDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && isoDay(time) === value;
}
