import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** The request was refused before it was sent. Retrying can't help. */
export class DestinationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DestinationError";
  }
}

export class ResponseTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Response body is larger than ${Math.round(maxBytes / 1024)} KB`);
    this.name = "ResponseTooLargeError";
  }
}

export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs / 1000}s`);
    this.name = "RequestTimeoutError";
  }
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeFetchOptions {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  /** Allows `localhost` over HTTP or HTTPS. Defaults to true outside production. */
  allowLocalhost?: boolean;
  /** Resolves a hostname. Tests stub it; it defaults to the system resolver. */
  resolve?: (hostname: string) => Promise<ResolvedAddress[]>;
}

export interface SafeResponse {
  status: number;
  headers: Record<string, string>;
  text: string;
  /** The origin that answered, when a redirect to another site left headers behind. */
  headersWithheldFrom?: string;
}

const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv6");
}

/** The eight 16-bit groups of an IPv6 address, including a trailing dotted quad. */
function ipv6Groups(address: string): number[] | null {
  let text = address.split("%")[0];
  const quad = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (quad) {
    const [a, b, c, d] = quad.slice(1).map(Number);
    text = `${text.slice(0, quad.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const parse = (part: string | undefined) =>
    part ? part.split(":").map((g) => parseInt(g, 16)) : [];
  const left = parse(head);
  const right = parse(tail);
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * The IPv4 address inside an IPv4-mapped (::ffff:0:0/96), IPv4-compatible
 * (::/96) or NAT64 (64:ff9b::/96) IPv6 address, which would reach it.
 */
function embeddedIPv4(address: string): string | null {
  const g = ipv6Groups(address);
  if (!g) return null;
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  const mapped = zeros(5) && g[5] === 0xffff;
  const compatible = zeros(6);
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  if (!mapped && !compatible && !nat64) return null;
  return [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join(".");
}

/** True for loopback, private, link-local, CGNAT, multicast, metadata and reserved addresses. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return BLOCKED.check(address, "ipv4");
  if (family === 6) {
    const v4 = embeddedIPv4(address);
    if (v4) return isBlockedAddress(v4);
    return BLOCKED.check(address, "ipv6");
  }
  return true;
}

async function systemResolve(hostname: string): Promise<ResolvedAddress[]> {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({
    address: r.address,
    family: r.family as 4 | 6,
  }));
}

/** A `lookup` for http.request that only ever returns the addresses already checked. */
export function pinnedLookup(addresses: ResolvedAddress[]): LookupFunction {
  return ((_hostname, options, callback) => {
    if (typeof options === "function") {
      callback = options;
      options = {};
    }
    if (options.all) {
      callback(null, addresses);
      return;
    }
    const match =
      addresses.find((a) => !options.family || a.family === options.family) ?? addresses[0];
    callback(null, match.address, match.family);
  }) as LookupFunction;
}

function isLocalhost(url: URL): boolean {
  return url.hostname === "localhost";
}

/**
 * Checks a URL's scheme and every address its host resolves to, and returns
 * the addresses to connect to. Throws DestinationError when any is refused.
 */
export async function checkDestination(
  url: URL,
  options: Pick<SafeFetchOptions, "allowLocalhost" | "resolve">,
): Promise<ResolvedAddress[]> {
  const allowLocalhost = options.allowLocalhost ?? process.env.NODE_ENV !== "production";
  const local = allowLocalhost && isLocalhost(url);

  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new DestinationError(
      url.protocol === "http:"
        ? `Refused ${url.origin}: only HTTPS is allowed outside local development`
        : `Refused ${url.protocol} URL: only HTTPS is allowed`,
    );
  }
  if (url.username || url.password) {
    throw new DestinationError("Refused a URL with credentials in it");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  let addresses: ResolvedAddress[];
  if (family) {
    addresses = [{ address: host, family: family as 4 | 6 }];
  } else {
    try {
      addresses = await (options.resolve ?? systemResolve)(host);
    } catch {
      addresses = [];
    }
    if (addresses.length === 0) {
      throw new DestinationError(`Could not resolve ${host}`);
    }
  }

  if (!local) {
    const refused = addresses.find((a) => isBlockedAddress(a.address));
    if (refused) {
      throw new DestinationError(
        `Refused ${url.hostname}: it resolves to ${refused.address}, a private or reserved address`,
      );
    }
  }
  return addresses;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** All that a redirect to another origin takes along: any other header can hold a key. */
const SHARED_HEADERS = new Set(["accept", "accept-language", "accept-encoding", "user-agent"]);

function send(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  addresses: ResolvedAddress[],
  maxBytes: number,
  signal: AbortSignal,
): Promise<SafeResponse> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method,
        headers,
        lookup: pinnedLookup(addresses),
        signal,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            response.destroy();
            reject(new ResponseTooLargeError(maxBytes));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          const flat: Record<string, string> = {};
          for (const [k, v] of Object.entries(response.headers)) {
            if (v !== undefined) flat[k] = Array.isArray(v) ? v.join(", ") : v;
          }
          resolve({
            status: response.statusCode ?? 0,
            headers: flat,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
        response.on("error", reject);
      },
    );
    request.on("error", reject);
    // `close` always comes, and after a 101 nothing else does. Once an answer is
    // complete, it changes nothing.
    request.on("close", () => {
      reject(new Error("The connection closed without a complete answer"));
    });
    if (body !== undefined) request.write(body);
    request.end();
  });
}

/**
 * Runs `work` for at most `timeoutMs`. Its signal is aborted then, but the wait
 * is over whether or not the work stops: a name lookup can't be cancelled.
 */
async function withTimeLimit<T>(
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new RequestTimeoutError(timeoutMs));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([work(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends an HTTP request only to public addresses over HTTPS, pinned to the
 * addresses it checked, following at most `maxRedirects` checked redirects,
 * and giving up after `timeoutMs` in all or `maxBytes` of body.
 *
 * The headers and the body are meant for the server in `input`. A redirect to
 * another origin gets only SHARED_HEADERS, and is refused if it wants the body.
 */
export async function safeFetch(
  input: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
  options: SafeFetchOptions,
): Promise<SafeResponse> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new DestinationError(`Invalid URL: ${input}`);
  }
  let method = init.method.toUpperCase();
  let headers = { ...init.headers };
  let body = init.body;
  let withheld = false;

  return withTimeLimit(options.timeoutMs, async (signal) => {
    for (let redirects = 0; ; redirects++) {
      const addresses = await checkDestination(url, options);
      // The lookup may have taken all the time there was.
      signal.throwIfAborted();
      const response = await send(url, method, headers, body, addresses, options.maxBytes, signal);
      const location = response.headers.location;
      if (!REDIRECTS.has(response.status) || !location) {
        return withheld ? { ...response, headersWithheldFrom: url.origin } : response;
      }

      if (redirects >= options.maxRedirects) {
        throw new DestinationError(`Stopped after ${options.maxRedirects} redirects`);
      }
      const next = new URL(location, url);
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === "POST")
      ) {
        method = "GET";
        body = undefined;
        headers = Object.fromEntries(
          Object.entries(headers).filter(([k]) => k.toLowerCase() !== "content-type"),
        );
      }
      if (next.origin !== url.origin) {
        if (body !== undefined) {
          // A query can hold a token of the server's, so the message leaves it out.
          const address = `${next.protocol}//${next.host}${next.pathname}${next.search && "?…"}`;
          throw new DestinationError(
            `Refused a redirect to ${address}: it would send the body to another site. If the body belongs there, make that address the step's URL`,
          );
        }
        const sent = Object.entries(headers);
        const shared = sent.filter(([k]) => SHARED_HEADERS.has(k.toLowerCase()));
        withheld ||= shared.length < sent.length;
        headers = Object.fromEntries(shared);
      }
      url = next;
    }
  });
}
