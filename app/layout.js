// Fonts are self-hosted (no requests to Google from visitors' browsers).
import "@fontsource/jost/300.css";
import "@fontsource/jost/400.css";
import "@fontsource/jost/500.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "./globals.css";

export const metadata = {
  title: "Article 17: privacy policies in plain English",
  description:
    "Analyze a privacy policy from a URL, PDF or pasted text. See what’s collected, who gets it, your rights and potential red flags.",
  openGraph: {
    title: "Article 17",
    description: "What did you really agree to? Privacy policies in plain English.",
    type: "website",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
