import { PageHero, PageShell } from "../components/site-shell";
import { createPageMetadata } from "../lib/metadata";
import { SupportSearch } from "./support-search";

export const metadata = createPageMetadata({
  title: "Support",
  description: "Quick answers about GWAP products and wallet safety, with human help on Telegram.",
  path: "/support",
});

export default function SupportPage() {
  return (
    <PageShell>
      <PageHero
        eyebrow="GWAP support"
        title="Ask a question."
        description="Get a quick answer about GWAP products and wallet safety. Staff will never message you first or ask for your seed phrase."
      />
      <section className="inner-section">
        <SupportSearch />
      </section>
    </PageShell>
  );
}
