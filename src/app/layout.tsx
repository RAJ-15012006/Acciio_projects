import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — AI Food Ordering & MCP Server",
  description:
    "Order safe, personalized food across 6 Indian cities with Twiggy Genie AI and remote Streamable HTTP MCP tools.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-orange-200 selection:text-zinc-900">
        {children}
      </body>
    </html>
  );
}
