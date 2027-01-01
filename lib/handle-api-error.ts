import { toast } from "sonner";

const FALLBACK = "Something went wrong";

/**
 * What an API's error answer says, in one line: the first of the reasons that
 * it gives, or else its `error`.
 */
export function apiErrorText(body: unknown, fallback = FALLBACK): string {
  const { error, details }: { error?: unknown; details?: unknown } = Object(body);
  const reasons = (Array.isArray(details) ? details : [])
    .map((detail: unknown) => Object(detail).message ?? detail)
    .filter((reason): reason is string => typeof reason === "string");
  if (reasons.length > 1) return `${reasons[0]} (and ${reasons.length - 1} more)`;
  return reasons[0] ?? (typeof error === "string" ? error : fallback);
}

export async function handleApiError(error: unknown): Promise<void> {
  let message = FALLBACK;

  if (error instanceof Response) {
    message = apiErrorText(await error.json().catch(() => null));
  } else if (error instanceof Error) {
    message = error.message;
  }

  toast.error(message);
}
