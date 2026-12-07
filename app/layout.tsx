import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Acme Renters Insurance (DEMO)", template: "%s · Acme Renters (DEMO)" },
  description: "DEMO site. Acme Renters Insurance is fictional. An agent-experience gateway demonstration.",
  robots: { index: false, follow: false },
  alternates: { types: { "text/markdown": "/agent/quote?format=md" } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="demo-banner" role="note">
          DEMO SITE: Acme Renters Insurance is fictional and sells nothing. Do not enter real personal information.
        </div>
        <header className="site">
          <div className="inner">
            <Link href="/">Acme Renters Insurance</Link>
            <nav>
              <Link href="/quote">Get a quote</Link>
              <Link href="/demo">How this demo works</Link>
              <Link href="/demo/agents">Agent activity</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site">
          <div className="inner">
            Demonstration of an agent gateway for insurance quote flows. Acme is not a real company, prices are invented,
            and personal fields never leave your browser. <Link href="/llms.txt">llms.txt</Link> ·{" "}
            <Link href="/agent/quote">Agent lane</Link> · <Link href="/demo">Attribution log</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
