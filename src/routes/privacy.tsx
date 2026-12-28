import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, PrivacyCopy } from "@/components/legal-notices";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage title="Privacy">
      <PrivacyCopy />
    </LegalPage>
  );
}
