/** Dois anéis entrelaçados: o "elo". Usado na landing e no sistema. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 34 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      aria-hidden="true"
      className={className}
    >
      <rect x="1.2" y="1.2" width="19" height="17.6" rx="8.8" />
      <rect x="13.8" y="1.2" width="19" height="17.6" rx="8.8" />
    </svg>
  );
}
