"use client";

import * as React from "react";

import { useSettingsProfile } from "../use-settings";

/** Foto do usuário logado (quando houver) ou as iniciais, para o menu lateral. */
export function AccountAvatar({ fallback }: { fallback: React.ReactNode }) {
  const profile = useSettingsProfile();
  const [brokenVersion, setBrokenVersion] = React.useState<string | null>(null);
  const version = profile.data?.has_avatar ? profile.data.avatar_version : "";

  if (!version || brokenVersion === version) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagem privada servida pelo BFF
    <img
      src={`/api/backend/auth/me/avatar/?v=${encodeURIComponent(version)}`}
      alt=""
      className="size-full rounded-full object-cover"
      onError={() => setBrokenVersion(version)}
    />
  );
}
