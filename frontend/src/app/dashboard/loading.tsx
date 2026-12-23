import { Skeleton } from "@/components/ui/skeleton";

/**
 * Troca de tela pelo menu: responde ao clique na hora, enquanto o servidor
 * devolve a página. Na primeira carga quem aparece é a espera do layout.
 */
export default function DashboardLoading() {
  return (
    <>
      <p role="status" className="sr-only">
        Carregando a tela…
      </p>
      <div aria-hidden="true" className="grid gap-6">
        <div className="grid gap-2.5">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </>
  );
}
