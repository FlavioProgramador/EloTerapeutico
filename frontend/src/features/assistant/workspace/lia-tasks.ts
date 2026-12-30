import {
  BarChart3,
  BookOpen,
  ClipboardList,
  FileSignature,
  MessageCircle,
  Sparkles,
} from "lucide-react";

export const TASK_ICONS: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  mensagem: MessageCircle,
  organizar: ClipboardList,
  documento: FileSignature,
  psicoeducacao: BookOpen,
  relatorio: BarChart3,
  livre: Sparkles,
};

/** Atalhos que preenchem a caixa de texto; o terapeuta completa antes de enviar. */
export const TASK_SHORTCUTS: Record<string, string[]> = {
  mensagem: [
    "Lembrete de sessão com pedido de confirmação",
    "Remarcar o horário de quinta",
    "Boas-vindas ao novo paciente",
    "Lembrete para quem tem sessão amanhã",
  ],
  organizar: [
    "Organize em tópicos as anotações abaixo:",
    "Separe combinados e próximos passos:",
  ],
  documento: [
    "Declaração de comparecimento",
    "Contrato terapêutico com regras de falta",
    "Aviso de férias do consultório",
  ],
  psicoeducacao: [
    "Higiene do sono em tópicos curtos",
    "Respiração diafragmática passo a passo",
    "O que esperar da terapia",
  ],
  livre: [
    "Como está minha agenda nesta semana?",
    "Quem está com pagamento vencido?",
    "Compare o financeiro deste mês com o anterior",
    "Quem não volta há mais de 30 dias?",
    "Quais horários estão livres nesta semana?",
    "Marque uma sessão para ",
    "Remarque a próxima sessão de ",
    "Gere a cobrança da última sessão de ",
    "Como faço para bloquear minhas férias?",
  ],
  relatorio: [
    "Relatório do mês atual",
    "Compare os últimos três meses",
    "Resumo do comparecimento do trimestre",
  ],
};
