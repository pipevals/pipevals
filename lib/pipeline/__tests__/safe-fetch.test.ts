import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import net from "node:net";
import { endOf } from "./end-of";
import {
  checkDestination,
  DestinationError,
  isBlockedAddress,
  pinnedLookup,
  RequestTimeoutError,
  ResponseTooLargeError,
  safeFetch,
  type ResolvedAddress,
} from "../safe-fetch";

describe("isBlockedAddress", () => {
  test.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00:ec2::254",
    "fc00::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "not an address",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  test.each([
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
  ])("allows %s", (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

const publicAddress: ResolvedAddress = { address: "93.184.215.14", family: 4 };
const resolveTo =
  (...addresses: ResolvedAddress[]) =>
  async () =>
    addresses;

describe("checkDestination", () => {
  const remote = { allowLocalhost: false, resolve: resolveTo(publicAddress) };

  test("allows HTTPS to a public address", async () => {
    expect(await checkDestination(new URL("https://api.example.com/x"), remote)).toEqual([
      publicAddress,
    ]);
  });

  test("refuses plain HTTP outside local development", async () => {
    await expect(checkDestination(new URL("http://api.example.com"), remote)).rejects.toThrow(
      "only HTTPS is allowed outside local development",
    );
  });

  test("refuses other schemes and credentials", async () => {
    await expect(checkDestination(new URL("ftp://example.com"), remote)).rejects.toThrow(
      "Refused ftp: URL",
    );
    await expect(
      checkDestination(new URL("https://user:pw@api.example.com"), remote),
    ).rejects.toThrow("credentials");
  });

  test("refuses a host when any of its addresses is private", async () => {
    await expect(
      checkDestination(new URL("https://api.example.com"), {
        allowLocalhost: false,
        resolve: resolveTo(publicAddress, { address: "10.0.0.5", family: 4 }),
      }),
    ).rejects.toThrow(
      "Refused api.example.com: it resolves to 10.0.0.5, a private or reserved address",
    );
  });

  test("refuses address literals without resolving them", async () => {
    let resolved = false;
    const options = {
      allowLocalhost: false,
      resolve: async () => {
        resolved = true;
        return [publicAddress];
      },
    };
    await expect(
      checkDestination(new URL("http://169.254.169.254/latest/meta-data"), options),
    ).rejects.toBeInstanceOf(DestinationError);
    await expect(
      checkDestination(new URL("https://169.254.169.254/latest/meta-data"), options),
    ).rejects.toThrow("169.254.169.254, a private or reserved address");
    await expect(checkDestination(new URL("https://[::ffff:127.0.0.1]/"), options)).rejects.toThrow(
      "private or reserved",
    );
    expect(resolved).toBe(false);
  });

  test("refuses a host that doesn't resolve", async () => {
    await expect(
      checkDestination(new URL("https://nowhere.invalid"), {
        allowLocalhost: false,
        resolve: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    ).rejects.toThrow("Could not resolve nowhere.invalid");
  });

  test("allows localhost only in local development", async () => {
    const local = { address: "127.0.0.1", family: 4 as const };
    expect(
      await checkDestination(new URL("http://localhost:3000"), {
        allowLocalhost: true,
        resolve: resolveTo(local),
      }),
    ).toEqual([local]);
    await expect(
      checkDestination(new URL("https://localhost:3000"), {
        allowLocalhost: false,
        resolve: resolveTo(local),
      }),
    ).rejects.toThrow("127.0.0.1, a private or reserved address");
  });
});

describe("pinnedLookup", () => {
  const addresses: ResolvedAddress[] = [
    publicAddress,
    { address: "2606:2800:21f:cb07:6820:80da:af6b:8b2c", family: 6 },
  ];
  const lookup = pinnedLookup(addresses);

  test("returns every checked address when asked for all", () => {
    lookup("api.example.com", { all: true }, (error, result) => {
      expect(error).toBeNull();
      expect(result).toEqual(addresses);
    });
  });

  test("returns a checked address of the requested family", () => {
    lookup("api.example.com", { family: 6 }, (_error, address, family) => {
      expect(address).toBe(addresses[1].address);
      expect(family).toBe(6);
    });
  });

  test("ignores whatever the hostname resolves to now", () => {
    // The connection asks again after the check; a changed DNS answer pointing
    // at a private address never reaches it.
    lookup("rebinding.example.com", {}, (_error, address) => {
      expect(address).toBe(publicAddress.address);
    });
  });
});

describe("safeFetch against a local server", () => {
  let server: ReturnType<typeof Bun.serve>;
  let other: ReturnType<typeof Bun.serve>;
  const seen: {
    path: string;
    method: string;
    auth: string | null;
    body: string;
  }[] = [];
  const options = {
    timeoutMs: 2000,
    maxBytes: 1024,
    maxRedirects: 2,
    allowLocalhost: true,
  };

  beforeAll(() => {
    other = Bun.serve({
      port: 0,
      fetch: (req) => new Response(JSON.stringify({ auth: req.headers.get("authorization") })),
    });
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        seen.push({
          path: url.pathname,
          method: req.method,
          auth: req.headers.get("authorization"),
          body: await req.text(),
        });
        switch (url.pathname) {
          case "/ok":
            return Response.json({ ok: true, method: req.method });
          case "/to-private":
            return Response.redirect("https://10.0.0.5/admin", 302);
          case "/loop":
            return Response.redirect("/loop", 302);
          case "/see-other":
            return new Response(null, {
              status: 303,
              headers: { location: "/ok" },
            });
          case "/to-other":
            return Response.redirect(`http://localhost:${other.port}/`, 307);
          case "/big":
            return new Response("x".repeat(2048));
          case "/slow":
            await Bun.sleep(500);
            return new Response("late");
          default:
            return new Response("missing", { status: 404 });
        }
      },
    });
  });

  afterAll(() => {
    server.stop(true);
    other.stop(true);
  });

  const at = (path: string) => `http://localhost:${server.port}${path}`;

  test("returns status, headers and body", async () => {
    const response = await safeFetch(at("/ok"), { method: "GET" }, options);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(response.text)).toEqual({ ok: true, method: "GET" });
  });

  test("returns error statuses instead of throwing", async () => {
    const response = await safeFetch(at("/nope"), { method: "GET" }, options);
    expect(response.status).toBe(404);
  });

  test("checks a redirect target before following it", async () => {
    await expect(safeFetch(at("/to-private"), { method: "GET" }, options)).rejects.toThrow(
      "it resolves to 10.0.0.5, a private or reserved address",
    );
  });

  test("stops after the redirect limit", async () => {
    await expect(safeFetch(at("/loop"), { method: "GET" }, options)).rejects.toThrow(
      "Stopped after 2 redirects",
    );
  });

  test("turns a POST into a GET without a body after a 303", async () => {
    seen.length = 0;
    const response = await safeFetch(
      at("/see-other"),
      {
        method: "POST",
        body: '{"a":1}',
        headers: { "content-type": "application/json" },
      },
      options,
    );
    expect(JSON.parse(response.text).method).toBe("GET");
    expect(seen.map((s) => [s.path, s.method, s.body])).toEqual([
      ["/see-other", "POST", '{"a":1}'],
      ["/ok", "GET", ""],
    ]);
  });

  test("drops credentials when a redirect changes origin", async () => {
    const response = await safeFetch(
      at("/to-other"),
      { method: "GET", headers: { Authorization: "Bearer token" } },
      options,
    );
    expect(JSON.parse(response.text)).toEqual({ auth: null });
  });

  test("gives up on a body over the limit", async () => {
    await expect(safeFetch(at("/big"), { method: "GET" }, options)).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
  });

  test("gives up after the timeout", async () => {
    await expect(
      safeFetch(at("/slow"), { method: "GET" }, { ...options, timeoutMs: 100 }),
    ).rejects.toBeInstanceOf(RequestTimeoutError);
  });

  test("refuses localhost when local development is off", async () => {
    await expect(
      safeFetch(at("/ok"), { method: "GET" }, { ...options, allowLocalhost: false }),
    ).rejects.toThrow("only HTTPS is allowed outside local development");
  });
});

describe("safeFetch following a redirect", () => {
  // Two servers. The path says what they answer, one segment per request:
  // /307-other/401 is a 307 to the other server, which then answers 401.
  type Site = "home" | "other";
  const servers = {} as Record<Site, ReturnType<typeof Bun.serve>>;
  const at = (site: Site, path: string) => `http://localhost:${servers[site].port}${path}`;
  const asked: { site: Site; method: string; headers: Record<string, string>; body: string }[] = [];
  const byTheClient = new Set(["host", "connection", "content-length", "transfer-encoding"]);

  beforeAll(() => {
    for (const site of ["home", "other"] as const) {
      servers[site] = Bun.serve({
        port: 0,
        async fetch(req) {
          const { pathname, search } = new URL(req.url);
          const [, step, ...rest] = pathname.split("/");
          const headers = [...req.headers].filter(([name]) => !byTheClient.has(name));
          asked.push({
            site,
            method: req.method,
            headers: Object.fromEntries(headers),
            body: await req.text(),
          });
          const [status, next] = step.split("-");
          const location = next && at(next as Site, `/${rest.join("/")}${search}`);
          return new Response(null, {
            status: Number(status),
            headers: location ? { location } : {},
          });
        },
      });
    }
  });

  beforeEach(() => {
    asked.length = 0;
  });

  afterAll(() => {
    servers.home.stop(true);
    servers.other.stop(true);
  });

  const body = '{"key":"placeholder-key"}';
  const harmless = {
    aCCEPT: "text/plain",
    "Accept-LANGUAGE": "it",
    "accept-encoding": "identity",
    "USER-agent": "pipevals",
  };
  const headers = {
    ...harmless,
    "X-API-Key": "placeholder-key",
    aUTHORIZATION: "Bearer placeholder-key",
    COOKIE: "session=placeholder-key",
    "proxy-Authorization": "Basic placeholder-key",
    "x-acme-SIGNATURE": "placeholder-key",
    "Idempotency-Key": "placeholder-key",
    "Content-Type": "application/json",
  };
  const lowerCase = (sent: Record<string, string>) =>
    Object.fromEntries(Object.entries(sent).map(([name, value]) => [name.toLowerCase(), value]));

  const follow = (path: string, init: Partial<Parameters<typeof safeFetch>[1]> = {}) =>
    safeFetch(
      at("home", path),
      { method: "GET", headers, ...init },
      { timeoutMs: 5000, maxBytes: 1024, maxRedirects: 3, allowLocalhost: true },
    );

  // The method after each redirect. When it stays the same, so does the body.
  const methods = ["GET", "POST", "PUT", "DELETE"];
  const cases = [
    { status: 301, after: ["GET", "GET", "PUT", "DELETE"] },
    { status: 302, after: ["GET", "GET", "PUT", "DELETE"] },
    { status: 303, after: ["GET", "GET", "GET", "GET"] },
    { status: 307, after: methods },
    { status: 308, after: methods },
  ].flatMap(({ status, after }) =>
    methods.map((method, i): [number, string, string] => [status, method, after[i]]),
  );
  const withBody = cases.filter(([, method]) => method !== "GET");

  test.each(cases)("%i after a %s: another site gets a %s without the key", async (...c) => {
    const [status, method, after] = c;
    expect((await follow(`/${status}-other/200`, { method })).status).toBe(200);
    expect(asked[0]).toMatchObject({ site: "home", method, headers: lowerCase(headers) });
    expect(asked.slice(1)).toEqual([
      { site: "other", method: after, headers: lowerCase(harmless), body: "" },
    ]);
  });

  test.each(withBody)("%i after a %s with a body: another site never gets it", async (...c) => {
    const [status, method, after] = c;
    const response = follow(`/${status}-other/200`, { method, body });
    if (after === method) {
      await expect(response).rejects.toBeInstanceOf(DestinationError);
      expect(asked).toHaveLength(1);
    } else {
      expect((await response).status).toBe(200);
      expect(asked[1]).toEqual({
        site: "other",
        method: after,
        headers: lowerCase(harmless),
        body: "",
      });
    }
    expect(asked[0]).toMatchObject({ site: "home", method, headers: lowerCase(headers) });
  });

  test.each(cases)("%i after a %s: the same site gets a %s with everything", async (...c) => {
    const [status, method, after] = c;
    // A DELETE's body is sent without its length, so the server doesn't see it.
    const sent = method === "POST" || method === "PUT" ? body : undefined;
    expect((await follow(`/${status}-home/200`, { method, body: sent })).status).toBe(200);
    const { "content-type": contentType, ...rest } = lowerCase(headers);
    const same = status !== 303 && after === method;
    expect(asked[1]).toEqual({
      site: "home",
      method: after,
      headers: same ? { "content-type": contentType, ...rest } : rest,
      body: (same && sent) || "",
    });
  });

  test("headers left behind don't come back when a second redirect leads home", async () => {
    await follow("/302-other/302-home/200");
    expect(asked.map((a) => [a.site, "x-api-key" in a.headers, "accept" in a.headers])).toEqual([
      ["home", true, true],
      ["other", false, true],
      ["home", false, true],
    ]);
  });

  test("a body goes on at the same site, and stops where the next redirect leaves it", async () => {
    await expect(
      follow("/307-home/308-other/200", { method: "POST", body }),
    ).rejects.toBeInstanceOf(DestinationError);
    expect(asked.map((a) => [a.site, a.body])).toEqual([
      ["home", body],
      ["home", body],
    ]);
  });

  test("refusing a body says where the redirect leads, without the query", async () => {
    const refused = follow("/307-other/200?token=placeholder-token", { method: "POST", body });
    const error = (await refused.catch((e) => e)) as Error;
    expect(error.message).toContain(`a redirect to ${at("other", "/200?…")}: `);
    expect(error.message).not.toContain("placeholder");
  });

  test("the answer names the site that didn't get the headers", async () => {
    const withheldFrom = async (...args: Parameters<typeof follow>) =>
      (await follow(...args)).headersWithheldFrom;
    expect(await withheldFrom("/302-other/401")).toBe(at("other", ""));
    expect(await withheldFrom("/302-other/302-home/401")).toBe(at("home", ""));
    expect(await withheldFrom("/302-other/401", { headers: harmless })).toBeUndefined();
    expect(await withheldFrom("/302-other/401", { headers: undefined })).toBeUndefined();
    expect(await withheldFrom("/302-home/401")).toBeUndefined();
    expect(await withheldFrom("/401")).toBeUndefined();
  });
});

describe("safeFetch always ends", () => {
  const NO_ANSWER = "The connection closed without a complete answer";
  const servers: net.Server[] = [];

  /** A server that does what `onRequest` says with the socket, and a promise of its close. */
  const listen = async (onRequest: (socket: net.Socket) => void) => {
    const closed = Promise.withResolvers<void>();
    const server = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.on("close", () => closed.resolve());
      socket.once("data", () => onRequest(socket));
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, "localhost", done));
    const { port } = server.address() as net.AddressInfo;
    return { url: `http://localhost:${port}/`, closed: closed.promise };
  };

  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });

  const get = (url: string, timeoutMs: number, resolve?: () => Promise<ResolvedAddress[]>) =>
    safeFetch(
      url,
      { method: "GET" },
      { timeoutMs, maxBytes: 1024, maxRedirects: 2, allowLocalhost: true, resolve },
    );

  test.each<[string, string, string]>([
    [
      "switches protocols",
      "HTTP/1.1 101 X\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n",
      NO_ANSWER,
    ],
    ["hangs up", "", "socket hang up"],
    ["stops half way", "HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nhalf", NO_ANSWER],
    [
      "stops inside a chunk",
      "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n9\r\nha",
      NO_ANSWER,
    ],
  ])("a server that %s ends the call at once", async (_what, answer, message) => {
    const { url, closed } = await listen((socket) => {
      socket.write(answer);
      if (!answer.includes("101")) setTimeout(() => socket.end(), 20);
    });
    const error = await endOf(get(url, 60_000));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(message);
    expect(await endOf(closed)).toBeUndefined();
  });

  test.each<[string, (socket: net.Socket) => void]>([
    ["says nothing", () => {}],
    ["only says that it goes on", (socket) => void socket.write("HTTP/1.1 103 X\r\n\r\n")],
    [
      "never comes to an end",
      (socket) => {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        const drip = setInterval(() => socket.write("."), 20);
        socket.on("close", () => clearInterval(drip));
      },
    ],
  ])("a server that %s ends the call at the limit, and sees it leave", async (_what, act) => {
    const { url, closed } = await listen(act);
    expect(await endOf(get(url, 200))).toBeInstanceOf(RequestTimeoutError);
    expect(await endOf(closed)).toBeUndefined();
  });

  const redirect = (to: string) =>
    `HTTP/1.1 302 X\r\nLocation: ${to}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`;

  test("a redirect to a server that says nothing ends the call at the limit", async () => {
    const silent = await listen(() => {});
    const { url } = await listen((socket) => void socket.end(redirect(silent.url)));
    expect(await endOf(get(url, 200))).toBeInstanceOf(RequestTimeoutError);
    expect(await endOf(silent.closed)).toBeUndefined();
  });

  test("the limit covers all redirects together", async () => {
    const { url } = await listen((socket) => {
      setTimeout(() => socket.end(redirect("/")), 100);
    });
    // Three answers of 100 ms each: every one of them is within the limit.
    expect(await endOf(get(url, 200))).toBeInstanceOf(RequestTimeoutError);
  });

  test("a name server that never answers ends the call at the limit", async () => {
    const call = get("https://api.example.com/", 200, () => new Promise(() => {}));
    expect(await endOf(call)).toBeInstanceOf(RequestTimeoutError);
  });

  test("nothing is sent when the name server answers after the limit", async () => {
    let connections = 0;
    const { url } = await listen(() => {});
    servers[0].on("connection", () => connections++);
    const { address, family } = servers[0].address() as net.AddressInfo;
    const lookup = Promise.withResolvers<ResolvedAddress[]>();
    expect(await endOf(get(url, 100, () => lookup.promise))).toBeInstanceOf(RequestTimeoutError);
    lookup.resolve([{ address, family: family === "IPv6" ? 6 : 4 }]);
    await Bun.sleep(100);
    expect(connections).toBe(0);
  });

  test("a lookup that fails after the limit goes unnoticed", async () => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", note);
    const lookup = Promise.withResolvers<ResolvedAddress[]>();
    const call = get("https://api.example.com/", 100, () => lookup.promise);
    expect(await endOf(call)).toBeInstanceOf(RequestTimeoutError);
    lookup.reject(new Error("ENOTFOUND"));
    await Bun.sleep(50);
    process.off("unhandledRejection", note);
    expect(unhandled).toEqual([]);
  });

  test("an answer stops the clock", async () => {
    const { url } = await listen((socket) => {
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
    });
    const started = spyOn(globalThis, "setTimeout");
    const stopped = spyOn(globalThis, "clearTimeout");
    try {
      expect(await endOf(get(url, 54_321))).toMatchObject({ text: "ok" });
      const clock = started.mock.calls.findIndex(([, ms]) => ms === 54_321);
      const timer = started.mock.results[clock].value;
      expect(stopped.mock.calls.some(([stoppedTimer]) => stoppedTimer === timer)).toBe(true);
    } finally {
      started.mockRestore();
      stopped.mockRestore();
    }
  });
});
