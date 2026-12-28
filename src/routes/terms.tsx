import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, TermsCopy } from "@/components/legal-notices";

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage title="Terms of use">
      <TermsCopy />
    </LegalPage>
  );
}
