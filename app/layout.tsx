import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tidy — Household operations",
  description: "Coordinate household requests, helper assignments and visit follow-through.",
  icons: {
    icon: "/tidy-icon.svg",
    shortcut: "/tidy-icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
