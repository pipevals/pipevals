export type PathSegment = string | number;

// The walker's whole-string dot-path pattern allows word characters and
// hyphens in a segment, so step slugs and UUIDs stay in dot notation.
const PLAIN_KEY = /^[\w-]+$/;

export function appendPath(base: string, segment: PathSegment): string {
  if (typeof segment === "number") return `${base}[${segment}]`;
  if (PLAIN_KEY.test(segment))
    return base === "" ? segment : `${base}.${segment}`;
  const quoted = segment.replace(/[\\"]/g, "\\$&");
  return `${base}["${quoted}"]`;
}

export function formatPath(base: string, segments: PathSegment[]): string {
  return segments.reduce<string>(appendPath, base);
}

export function stepOutputPath(stepId: string): string {
  return appendPath("steps", stepId);
}
