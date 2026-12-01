import type { Metadata } from "next";

import { PublicBooking } from "@/features/agenda/public/public-booking";

export const metadata: Metadata = {
  title: "Agendar sessão",
  robots: { index: false, follow: false },
};

export default async function PublicBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicBooking slug={slug} />;
}
