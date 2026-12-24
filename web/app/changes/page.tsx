import type { Metadata } from "next";
import { ChangesView } from "@/components/ChangesView";

export const metadata: Metadata = {
  title: "Changes",
  description:
    "Every claim Blocklore published, corrected or refined, newest first, with what it said before.",
  alternates: { canonical: "/changes" },
};

export default function Changes() {
  return <ChangesView n={1} />;
}
