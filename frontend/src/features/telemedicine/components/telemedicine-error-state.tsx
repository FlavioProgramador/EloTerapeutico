import { CircleCheck, ShieldAlert, ArrowLeft, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function TelemedicineErrorState({
  message,
  hint,
  onRetry,
}: {
  message: string;
  hint?: string;
  onRetry?: () => void;
}) {
  const router = useRouter();

  const handleBack = () => {
    if (window.history.length > 2) {
      router.back();
    } else {
      if (window.location.pathname.includes('/dashboard')) {
        router.push('/dashboard/agenda');
      } else {
        window.close();
      }
    }
  };

  return (
    <div className="py-10 text-center" role="alert">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-destructive/10 text-destructive">
        <ShieldAlert className="size-5" />
      </span>
      <h2 className="mt-4 text-lg font-bold">Não foi possível acessar a sala</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {message}
      </p>
      {hint ? (
        <p className="mt-4 text-xs text-muted-foreground">{hint}</p>
      ) : null}
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {onRetry ? (
          <Button onClick={onRetry} leftIcon={<RotateCcw className="size-4" />}>
            Tentar de novo
          </Button>
        ) : null}
        <Button variant="outline" onClick={handleBack}>
          <ArrowLeft className="mr-2 size-4" />
          Voltar / Fechar
        </Button>
      </div>
    </div>
  );
}

export function TelemedicineEndedState({ onRejoin }: { onRejoin?: () => void } = {}) {
  const router = useRouter();
  
  const handleBack = () => {
    if (window.history.length > 2) {
      router.back();
    } else {
      // Se não houver histórico (ex: abriu em nova aba), tenta fechar a aba
      // ou volta para uma rota segura.
      if (window.location.pathname.includes('/dashboard')) {
        router.push('/dashboard/agenda');
      } else {
        window.close();
      }
    }
  };

  return (
    <div className="py-10 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-600">
        <CircleCheck className="size-6" />
      </span>
      <h2 className="mt-4 text-xl font-bold">Atendimento encerrado</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        A câmera, o microfone e as credenciais temporárias foram liberados.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        {onRejoin ? (
          <Button onClick={onRejoin} leftIcon={<RotateCcw className="size-4" />}>
            Entrar de novo
          </Button>
        ) : null}
        <Button variant="outline" onClick={handleBack}>
          <ArrowLeft className="mr-2 size-4" />
          Voltar / Fechar
        </Button>
      </div>
    </div>
  );
}
