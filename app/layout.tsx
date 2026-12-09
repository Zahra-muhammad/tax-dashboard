import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "FinApt Tax", template: "%s · FinApt Tax" },
  description: "Internal admin panel for the FinApt Group Tax Department.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="min-h-full text-[13.5px] leading-relaxed">{children}</body>
    </html>
  );
}
