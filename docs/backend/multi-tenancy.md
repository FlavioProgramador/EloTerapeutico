# Isolamento de dados e multi-tenancy

> Regras completas, verificações automáticas e pendências: [Segurança multi-tenant](../08-seguranca/multi-tenancy.md). Papéis, convites e equipe: [Organizações](../05-modulos/organizacoes/README.md).

## Situação atual

`apps.organizations` implementa organizações, vínculos (memberships), papéis e convites. Os recursos da clínica (pacientes, prontuário, agenda, financeiro, documentos, formulários e comunicações) guardam a organização dona, e o backend confere, a cada requisição, se a pessoa tem vínculo ativo com ela. O isolamento é lógico, por coluna, e não por banco separado.

Nem tudo é da clínica. `WorkingHours`, `PracticeSettings` e `AgendaPreferences` pertencem à pessoa, não guardam organização e valem em todas as clínicas dela. Filtre-os pelo usuário autenticado e não os trate como configuração da clínica.

Dentro da mesma clínica continuam valendo outras camadas: o papel da pessoa, o vínculo do terapeuta com o paciente e a autoria nas evoluções confidenciais.

## Como o escopo é identificado

O escopo parte da organização ativa (`request.organization`, obtida com `ensure_request_organization`) e de `request.user`, e é aplicado em:

- querysets das views;
- selectors;
- managers e querysets customizados;
- validações de serializers;
- permissions por capacidade e por objeto;
- services que recebem organização e usuário como parâmetros;
- filtros de autoria e confidencialidade.

Exemplo conceitual:

```python
def get_patient_for_organization(*, organization, patient_id):
    return Patient.objects.filter(organization=organization, id=patient_id).first()
```

Retornar `None` para um identificador fora do escopo reduz a possibilidade de enumeração de recursos.

## Recursos que exigem isolamento

- pacientes e responsáveis;
- prontuários, anamneses, evoluções e anexos;
- consultas, bloqueios, salas e pacotes;
- transações e relatórios financeiros;
- templates e documentos gerados;
- formulários e submissões;
- assinatura e cobranças SaaS;
- comunicações, preferências, tentativas e notificações;
- exportações e arquivos temporários.

## Regras obrigatórias

### Filtrar antes de resolver o identificador

Evite:

```python
resource = Resource.objects.get(id=resource_id)
if resource.organization_id != request.organization.id:
    raise PermissionDenied
```

Prefira:

```python
resource = get_object_or_404(
    Resource.objects.filter(organization=request.organization),
    id=resource_id,
)
```

A segunda forma evita revelar se o objeto existe em outra clínica.

### Validar relações recebidas

Um objeto principal filtrado corretamente ainda pode receber referências alheias no payload. Exemplos:

- consulta da clínica A associada a paciente da clínica B;
- documento da clínica A criado com modelo da clínica B;
- transação vinculada a consulta fora do escopo;
- formulário associado a paciente não autorizado.

Serializers e services devem validar todas as relações no mesmo escopo.

### Preservar o escopo em tarefas e exportações

Workers não possuem `request.user`. O job persistido deve armazenar a organização e o usuário solicitante, e o worker deve reaplicar o escopo ao carregar os dados.

### Proteger arquivos

O UUID ou caminho do arquivo não é autorização. Antes do download:

1. carregue o registro pela organização ativa;
2. valide autoria ou permission adicional;
3. confirme que o arquivo pertence ao registro;
4. gere URL temporária ou resposta privada;
5. audite o acesso quando necessário.

## Administradores

Acesso administrativo ampliado deve ser explícito. Não use `is_staff` ou `is_superuser` como bypass implícito em toda consulta sem registrar a decisão.

Para cada exceção administrativa, documente:

- quem pode usar;
- em qual interface;
- quais recursos são visíveis;
- se o conteúdo clínico é exibido;
- como o acesso é auditado;
- quais exportações são permitidas.

## Confidencialidade por autor

Prontuários podem exigir uma camada adicional além do proprietário. Evoluções confidenciais devem ser filtradas por autor ou permission específica, mesmo quando mais de um profissional tiver acesso ao mesmo paciente.

## Billing

Planos, assinaturas, ordens e pagamentos devem ser resolvidos pelo usuário titular. Eventos de webhook não partem de um usuário autenticado; nesse caso, o escopo deve ser reconstruído a partir de identificadores externos previamente vinculados e validados.

## Comunicações públicas

Links públicos devem usar tokens:

- aleatórios e suficientemente fortes;
- persistidos apenas como hash;
- com expiração;
- com finalidade e escopo limitados;
- de uso único quando aplicável;
- sujeitos a rate limiting.

O token nunca transforma o endpoint em acesso amplo ao paciente ou prontuário.

## Testes mínimos de isolamento

Para cada domínio sensível, crie duas organizações, com um usuário em cada (A e B), e confirme:

- usuário A lista apenas seus registros;
- usuário A recebe `404` ou negação equivalente ao consultar registro de B;
- usuário A não consegue criar vínculo com registro de B;
- filtros e busca não removem o escopo;
- exportação de A não contém dados de B;
- worker de A não processa dados de B;
- arquivos de B não são acessíveis por UUID conhecido;
- administradores seguem a regra explícita definida.

## Limitações

Rotas públicas, escritas que citam outra clínica só no corpo, caches e integrações externas ainda dependem de revisão por módulo. Veja [Limitações conhecidas](../01-visao-geral/limitacoes.md).
