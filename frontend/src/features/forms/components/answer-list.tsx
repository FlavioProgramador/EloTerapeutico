import { AlertTriangle } from "lucide-react";

import { answerText, type PatientFormAnswer } from "../patient-forms";

/** As respostas na ordem das perguntas, com os títulos de seção. */
export function AnswerList({ answers }: { answers: PatientFormAnswer[] }) {
  return (
    <dl className="space-y-4">
      {answers.map((answer) =>
        answer.type === "heading" ? (
          <div key={answer.id} className="border-b border-border pb-1 text-sm font-semibold">
            {answer.label}
          </div>
        ) : (
          <div key={answer.id}>
            <dt className="text-xs text-muted-foreground">{answer.label}</dt>
            <dd
              className={
                answerText(answer) === "Sem resposta"
                  ? "mt-0.5 text-sm text-muted-foreground"
                  : "mt-0.5 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]"
              }
            >
              {answerText(answer)}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

/**
 * Aviso fixo de escala (por exemplo, a pergunta 9 do PHQ-9). Vem de uma regra
 * do sistema, não de IA, e aparece sempre que a resposta marcou o item.
 */
export function AttentionNotice({ items }: { items?: string[] | null }) {
  if (!items?.length) return null;
  return (
    <div className="flex gap-2.5 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-3 text-[13px] text-danger">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-medium">Resposta que pede atenção</p>
        <ul className="mt-0.5 list-disc pl-4">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
