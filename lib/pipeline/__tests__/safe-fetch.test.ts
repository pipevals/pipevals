import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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
    expect(
      await checkDestination(new URL("https://api.example.com/x"), remote),
    ).toEqual([publicAddress]);
  });

  test("refuses plain HTTP outside local development", async () => {
    await expect(
      checkDestination(new URL("http://api.example.com"), remote),
    ).rejects.toThrow("only HTTPS is allowed outside local development");
  });

  test("refuses other schemes and credentials", async () => {
    await expect(
      checkDestination(new URL("ftp://example.com"), remote),
    ).rejects.toThrow("Refused ftp: URL");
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
      checkDestination(
        new URL("http://169.254.169.254/latest/meta-data"),
        options,
      ),
    ).rejects.toBeInstanceOf(DestinationError);
    await expect(
      checkDestination(
        new URL("https://169.254.169.254/latest/meta-data"),
        options,
      ),
    ).rejects.toThrow("169.254.169.254, a private or reserved address");
    await expect(
      checkDestination(new URL("https://[::ffff:127.0.0.1]/"), options),
    ).rejects.toThrow("private or reserved");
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
      fetch: (req) =>
        new Response(
          JSON.stringify({ auth: req.headers.get("authorization") }),
        ),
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
    await expect(
      safeFetch(at("/to-private"), { method: "GET" }, options),
    ).rejects.toThrow("it resolves to 10.0.0.5, a private or reserved address");
  });

  test("stops after the redirect limit", async () => {
    await expect(
      safeFetch(at("/loop"), { method: "GET" }, options),
    ).rejects.toThrow("Stopped after 2 redirects");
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
    await expect(
      safeFetch(at("/big"), { method: "GET" }, options),
    ).rejects.toBeInstanceOf(ResponseTooLargeError);
  });

  test("gives up after the timeout", async () => {
    await expect(
      safeFetch(at("/slow"), { method: "GET" }, { ...options, timeoutMs: 100 }),
    ).rejects.toBeInstanceOf(RequestTimeoutError);
  });

  test("refuses localhost when local development is off", async () => {
    await expect(
      safeFetch(
        at("/ok"),
        { method: "GET" },
        { ...options, allowLocalhost: false },
      ),
    ).rejects.toThrow("only HTTPS is allowed outside local development");
  });
});
