import { answerText, type PatientFormAnswer } from "./patient-forms";

interface PrintInput {
  formName: string;
  patientName: string;
  submittedAt: string | null;
  score: number | null;
  scoreBand: string;
  answers: PatientFormAnswer[];
}

const STYLE = `
  body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:32px;max-width:720px}
  h1{font-size:20px;margin:0 0 4px}p.meta{color:#555;margin:0 0 20px}
  h2{font-size:15px;margin:20px 0 6px;border-bottom:1px solid #ccc;padding-bottom:4px}
  dt{color:#555;font-size:12px;margin-top:12px}dd{margin:2px 0 0;white-space:pre-wrap}
  footer{margin-top:28px;color:#777;font-size:11px}
`;

/**
 * Abre as respostas numa janela só para imprimir. O texto entra por textContent,
 * nunca como HTML: o que o paciente escreveu não vira código na página.
 */
export function printAnswers(input: PrintInput): boolean {
  const view = window.open("", "_blank", "width=820,height=900");
  if (!view) return false;
  const doc = view.document;
  doc.title = `${input.formName} · ${input.patientName}`;
  const style = doc.createElement("style");
  style.textContent = STYLE;
  doc.head.appendChild(style);

  const add = (parent: HTMLElement, tag: string, text: string, className?: string) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  };
  const body = doc.body;
  add(body, "h1", input.formName);
  const when = input.submittedAt ? `Respondido em ${new Date(input.submittedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "";
  const score = input.score !== null ? ` · ${input.score} pontos (${input.scoreBand})` : "";
  add(body, "p", `${input.patientName}${when ? ` · ${when}` : ""}${score}`, "meta");
  const list = doc.createElement("dl");
  body.appendChild(list);
  for (const answer of input.answers) {
    if (answer.type === "heading") {
      add(list, "h2", answer.label);
      continue;
    }
    add(list, "dt", answer.label);
    add(list, "dd", answerText(answer));
  }
  add(body, "footer", "Documento com dados clínicos. Guarde e descarte com o mesmo cuidado do prontuário.");
  view.focus();
  view.print();
  return true;
}
