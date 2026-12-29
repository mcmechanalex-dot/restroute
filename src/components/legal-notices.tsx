import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

export function PrivacyCopy() {
  return (
    <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
      <p>RestRoute helps you find a place to stop. You do not need an account to use the map.</p>
      <p>If you choose “Use my location,” that position is used only to sort nearby stops. It is not saved as a travel history, and it is not sold.</p>
      <p>When the map looks up places, the area on the screen is sent to OpenStreetMap’s public servers. That request does not include your name.</p>
      <p>A clean or not-clean mark, a new stop, and any amenity a guest adds are shared with the stop only. They have no name and no account. A later guest can edit or remove a stop that a guest added. If a Google photo is available, the place name and position are sent to Google so the picture travelers posted there can be shown. That picture stays on Google. Ratings, photos you upload, favorites, the checklist, and the record that you accepted the terms stay in this browser until you clear the site data. Recent searches keep only the place name and map position, so you can reopen them. A photo you upload is checked on the device. Close-ups of people are refused and are not kept.</p>
      <p>Sponsored cards are chosen from the filters on this device. Your route is not sent to an advertiser.</p>
      <p>Weather, if you turn it on, asks a public weather service about the area you are viewing.</p>
      <p>Owner analytics are private. They are not part of the public site. Only the owner can sign in to see them.</p>
    </div>
  );
}

export function TermsCopy() {
  return (
    <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
      <p>RestRoute is general information to help you find a place to stop. It is not a navigation, safety, medical, or emergency service.</p>
      <p>Hours, amenities, cleanliness, and whether a place is open can change. You decide whether to stop.</p>
      <p>
        Place information comes from OpenStreetMap contributors and from notes saved on your device. OpenStreetMap data is used under the{" "}
        <a className="underline" href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noreferrer">
          Open Database License
        </a>
        . It is provided as-is.
      </p>
      <p>Map tiles are provided by Esri. Place data and map tiles remain the work of their providers.</p>
      <p>Sponsored listings are paid and labeled. They are not a recommendation.</p>
      <p>To the extent the law allows, you accept the risks of travel and of relying on this information.</p>
      <p>The public site is operated as RestRoute at restroute.ai.</p>
    </div>
  );
}

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-paper text-ink">
      <header className="bg-navy px-4 py-3">
        <a href="/" aria-label="Back to RestRoute">
          <Logo />
        </a>
      </header>
      <article className="mx-auto max-w-2xl px-5 py-8">
        <h1 className="text-3xl font-extrabold text-navy">{title}</h1>
        {children}
        <p className="mt-8 text-sm text-muted">
          <a href="/" className="font-semibold text-teal-deep">
            Back to the map
          </a>
          {" · "}
          <a href="/privacy" className="underline">
            Privacy
          </a>
          {" · "}
          <a href="/terms" className="underline">
            Terms
          </a>
        </p>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Places ©{" "}
          <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>{" "}
          contributors. Map tiles © Esri.
        </p>
      </article>
    </main>
  );
}
