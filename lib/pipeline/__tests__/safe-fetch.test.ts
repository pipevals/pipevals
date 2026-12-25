import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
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
