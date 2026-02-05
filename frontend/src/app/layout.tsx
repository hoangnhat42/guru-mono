import type { Metadata } from "next";
import { Montserrat, Geist_Mono } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider } from "@/contexts/AuthContext";
import "./globals.css";

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "GURU",
  description:
    "Idea to app in seconds, with your personal full stack engineer. Build, deploy, and manage containerized applications with AI assistance.",
  keywords: [
    "AI",
    "full stack",
    "development",
    "containers",
    "Next.js",
    "deployment",
    "coding assistant",
  ],
  authors: [{ name: "GURU" }],
  creator: "GURU",
  publisher: "GURU",
  openGraph: {
    title: "GURU",
    description:
      "Idea to app in seconds, with your personal full stack engineer",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "GURU",
    description:
      "Idea to app in seconds, with your personal full stack engineer",
  },
  robots: {
    index: true,
    follow: true,
  },
  viewport: "width=device-width, initial-scale=1",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html suppressHydrationWarning={true} lang="en">
      <body
        suppressHydrationWarning={true}
        className={`${montserrat.variable} ${geistMono.variable} antialiased`}
      >
        <AuthProvider>
          <ThemeProvider
            defaultTheme="system"
            storageKey="ui-theme"
          >
            <Toaster
              position="top-right"
              toastOptions={{
                className: "glass text-foreground",
                style: {
                  fontFamily: "var(--font-montserrat)",
                  fontSize: "14px",
                  background: "var(--glass-bg-strong)",
                  backdropFilter: "blur(20px)",
                  border: "1px solid var(--glass-border)",
                  color: "var(--foreground)",
                },
              }}
            />
            {children}
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
