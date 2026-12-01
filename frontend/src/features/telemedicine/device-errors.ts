/**
 * Traduz a falha do navegador ao abrir câmera/microfone. Não é erro fatal:
 * a pessoa pode liberar o acesso e tentar de novo, ou seguir sem os dispositivos.
 */
export function deviceErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "O navegador bloqueou a câmera e o microfone. Libere o acesso no ícone ao lado do endereço do site e tente de novo, ou siga sem eles.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Nenhuma câmera ou microfone foi encontrado. Conecte um dispositivo e tente de novo, ou siga sem ele.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "A câmera ou o microfone está em uso por outro programa. Feche-o e tente de novo, ou siga sem ele.";
  }
  return "Não foi possível abrir a câmera ou o microfone. Revise as permissões do navegador ou siga sem eles.";
}
