/** Where the sign-in library is mounted (app/api/auth/[...all]/route.ts). */
const BASE_PATH = "/api/auth";

/**
 * The library's routes that the app uses. The library and its plugins mount
 * more than seventy, whether or not anything calls them, and an update can add
 * others. So this list says what is open, and everything else does not exist.
 *
 * Before you add one, read what it answers, and to whom: everybody who has
 * signed in is a guest of the demo, and to the library a guest is a member.
 */
const OPEN_ROUTES = [
  // The button on the sign-in page, and where GitHub sends people back.
  "/sign-in/social",
  "/callback/github",
  // Where the library itself sends a sign-in that failed.
  "/error",
  // The menu in the header.
  "/sign-out",
  // The settings page for API keys.
  "/api-key/list",
  "/api-key/create",
  "/api-key/delete",
];

/** The form on the sign-in page, in development. */
const PASSWORD_ROUTES = ["/sign-in/email"];

/**
 * The library's handler, for the open routes alone. A path is compared as it
 * came, letter by letter, and the library never sees any other request. This
 * is about requests: the server's own calls (`auth.api`) do not pass here.
 */
export function onlyOpenRoutes(
  handler: (request: Request) => Promise<Response>,
  { passwords }: { passwords: boolean },
): (request: Request) => Promise<Response> {
  const open = new Set(
    [...OPEN_ROUTES, ...(passwords ? PASSWORD_ROUTES : [])].map((route) => BASE_PATH + route),
  );
  return async (request) =>
    open.has(new URL(request.url).pathname)
      ? handler(request)
      : Response.json({ error: "Not found" }, { status: 404 });
}
