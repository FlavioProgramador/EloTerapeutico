import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { MODULES, moduleBySlug } from "@/features/landing/modules";
import { ModulePage } from "@/features/landing/modules/module-page";
import "@/features/landing/styles/landing.css";
import "@/features/landing/styles/modules.css";

export function generateStaticParams() {
  return MODULES.map((spec) => ({ slug: spec.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const spec = moduleBySlug((await params).slug);
  if (!spec) return {};
  return {
    title: `${spec.name} | Elo Terapêutico`,
    description: spec.lead,
    alternates: { canonical: `/modulos/${spec.slug}` },
  };
}

export default async function ModuleRoute({ params }: { params: Promise<{ slug: string }> }) {
  const spec = moduleBySlug((await params).slug);
  if (!spec) notFound();
  return (
    <SmoothScroll>
      <ModulePage spec={spec} />
    </SmoothScroll>
  );
}
