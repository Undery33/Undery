import type { Metadata } from "next";
import { PlayArchive } from "./play-archive";
import "./valorant.css";

export const metadata: Metadata = { title: "Valorant" };

export default function ValorantPage() {
  return <PlayArchive />;
}
