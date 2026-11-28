import type { Metadata } from "next";
import { JsonLab } from "./json-lab";

export const metadata: Metadata = { title: "JSON viewer lab" };

export default function JsonLabPage() {
  return <JsonLab />;
}
