"use client";

import { useCatalog } from "@/features/settings/catalogs";

/** Convênios ativos da clínica como sugestões do campo; outro nome pode ser digitado. */
export function InsuranceOptions({ id }: { id: string }) {
  const { data = [] } = useCatalog("insurances");
  return (
    <datalist id={id}>
      {data
        .filter((item) => item.is_active)
        .map((item) => (
          <option key={item.id} value={item.name} />
        ))}
    </datalist>
  );
}
