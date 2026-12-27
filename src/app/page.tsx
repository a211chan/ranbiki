import { AppShell } from "@/components/AppShell";
import { findArt } from "@/lib/artFiles";

export default function Home() {
  return <AppShell art={findArt()} />;
}
