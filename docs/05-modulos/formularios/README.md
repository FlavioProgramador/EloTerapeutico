# Módulo de formulários

**Status: implementado.**

## Finalidade

Permitir que o profissional construa formulários, reutilize templates, associe submissões a pacientes/consultas e armazene respostas estruturadas.

## Entidades

- `FormTemplate`;
- `TherapeuticForm`;
- `FormField`;
- `FormSubmission`;
- `FormAnswer`.

Formulários têm owner, categoria, descrição, status ativo/arquivado e origem opcional em template. Campos possuem tipo, label, placeholder, ajuda, obrigatoriedade, ordem, visibilidade, ID interno e configuração JSON.

Submissões têm status `draft`, `submitted`, `reviewed` ou `archived`, podendo referenciar paciente, profissional e consulta. Cada resposta é única por submissão e campo.

## Regras

- archive/restore atualizam autor e timestamp;
- submissão registra usuário e horário ao enviar;
- campos são ordenados por `order` e ID;
- configuração JSON deve ser validada pelo serializer;
- campos removidos não podem invalidar histórico protegido sem estratégia de versão;
- submissão enviada não deve ser alterada como se fosse rascunho sem regra explícita.

## API

Prefixo `/api/v1/forms/`:

- lista/criação e detalhe;
- `duplicate/`, `archive/`, `restore/`;
- submissões por formulário;
- templates e detalhe;
- criação a partir de template;
- detalhe e `submit/` de submissão.

## Frontend

Rota `/dashboard/formularios` contém construtor e gestão. Validação cliente melhora usabilidade, mas o backend deve validar tipo e obrigatoriedade.

## Permissões e segurança

O escopo é a organização ativa; o terapeuta da equipe vê só os próprios formulários. Ver respostas exige `forms.view_answers` e acesso ao prontuário do paciente. Respostas podem conter dados sensíveis e devem ser tratadas conforme o contexto clínico. JSON não deve aceitar HTML executável. Exportações precisam de autorização e auditoria.

## Limitações

- política de imutabilidade/revisão após submissão precisa permanecer consistente em todos os endpoints;
- o paciente responde pelo link pessoal ou pelo [portal](../portal-do-paciente/README.md), que mostra só o que a clínica já enviou;
- retenção depende da política institucional;
- templates globais exigem governança administrativa.

[Voltar aos módulos](../README.md)

## Envio ao paciente

Pelo menu do paciente ou pela aba Formulários do prontuário, quem gere o paciente e tem acesso ao prontuário escolhe um formulário ou modelo pronto e recebe um link pessoal.

- O link usa o token público das Comunicações: vale 7 dias, só o hash fica no banco e para de funcionar quando o formulário é respondido ou o envio é cancelado.
- Enviar de novo um formulário ainda pendente reaproveita o envio. Um modelo pronto vira formulário da clínica no primeiro envio.
- WhatsApp: abre a conversa com a mensagem pronta, sem o nome do formulário. E-mail: passa pelo canal, preferências e limites de Comunicações.
- Se a automação "Envio de formulário" estiver ativa, o sistema avisa para não mandar em dobro.
- As respostas abrem só para quem acessa o prontuário, e a leitura é auditada.
- Na página pública, uma falha de envio não apaga o que o paciente escreveu.

## Painel de respostas

Na lista de formulários, os números **Aguardando** e **Respondidos** abrem um painel lateral com os envios daquele formulário, em três abas:

- **Novas** (`submitted`): respondidas e ainda não lidas. O nome do formulário mostra o selo "N novas".
- **Revisadas** (`reviewed`): quem marcou e quando (`reviewed_by`, `reviewed_at`). Dá para voltar uma resposta para "Novas".
- **Aguardando**: envios com link e sem resposta, com até quando o link vale. Ações: copiar um link novo, lembrar por e-mail e cancelar o envio. Só aparecem para quem pode enviar formulários ao paciente.

Regras:

- Só entram pacientes cujo prontuário a pessoa pode abrir (`clinical_record_access_q`), a mesma regra da aba Formulários do prontuário. Os contadores da lista seguem essa mesma regra.
- Marcar ou desmarcar como revisada grava auditoria `UPDATE` e é feito por `update()`, sem `save()`: voltar para `submitted` pelo `save()` dispararia de novo o evento `form.submitted` e uma automação poderia escrever ao paciente.
- Escalas com item que pede atenção (por exemplo, a pergunta 9 do PHQ-9) mostram um aviso fixo no painel e no prontuário. É regra do sistema, não IA.
- O aviso "Formulário respondido" do sino abre o painel (`/dashboard/formularios?respostas=<id>`) quando quem enviou enxerga o formulário; senão, o prontuário.
- Com os rascunhos clínicos ligados pelo dono, "Resumir com a Lia" resume anamneses e questionários (não escalas). Ver [Assistente Lia](../assistente-lia.md#resumo-de-anamnese).
- Imprimir abre uma janela só com as respostas, montada por `textContent`, sem HTML vindo do paciente.

API:

- `GET /api/v1/forms/<id>/responses/?tab=new|reviewed|waiting` → `{count, next, previous, results[], counts{new, reviewed, waiting}, form}`. Cada item traz `patient{id, name}`, datas de envio, resposta e revisão, `reviewed_by`, pontuação, `attention[]` e `link_expires_at`. Exige `forms.view_answers`.
- `POST /api/v1/forms/patients/<patient_id>/<submission_id>/review/` `{reviewed: bool}` → resumo do envio. Só vale para respostas enviadas.
- A lista de formulários ganhou `new_count`.
