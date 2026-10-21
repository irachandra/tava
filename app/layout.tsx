import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tidy — Cleaning, coordinated",
  description: "Book cleaning teams and run your cleaning business in one place.",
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
