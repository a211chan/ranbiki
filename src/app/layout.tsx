import type { Metadata, Viewport } from "next";
import { Geist_Mono, Noto_Sans_JP, Noto_Serif_JP } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";
import { ICON_VERSION } from "@/lib/ranbikiMark";

const notoSansJP = Noto_Sans_JP({
  variable: "--font-noto-sans-jp",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

/** 見出し・記事タイトル・数字用の明朝。使う文字の分だけ後から読み、届くまでは端末の書体で出す */
const notoSerifJP = Noto_Serif_JP({
  variable: "--font-noto-serif-jp",
  subsets: ["latin"],
  weight: ["600"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Ranbiki",
  description: "あなたの興味で蒸留するパーソナルAIニュース",
  applicationName: "Ranbiki",
  manifest: "/manifest.json",
  // /favicon.ico は src/app/favicon.ico から自動出力。icons を明示すると icon.svg の自動出力は
  // 上書きされるため、SVG 版はここで指定する（実体は src/app/icon.svg）。
  icons: {
    icon: [{ url: `/icon.svg?v=${ICON_VERSION}`, type: "image/svg+xml", sizes: "any" }],
    apple: `/icons/180?v=${ICON_VERSION}`,
  },
  appleWebApp: { capable: true, title: "Ranbiki", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#141D26",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className={`${notoSansJP.variable} ${notoSerifJP.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh font-sans">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
