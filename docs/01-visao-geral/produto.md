# Produto

## Problema tratado

Profissionais que realizam atendimentos terapêuticos costumam administrar agenda, dados cadastrais, registros clínicos, documentos e cobranças em ferramentas separadas. O Elo Terapêutico reúne esses fluxos em uma aplicação única e relaciona cada operação à clínica e ao profissional responsável.

## Público-alvo

- terapeutas e profissionais de saúde com agenda própria;
- clínicas com equipe, em que recepção e financeiro têm acesso limitado pelo papel;
- pacientes, pelo agendamento online, pelo portal e pelos links que a clínica envia;
- administradores responsáveis pelo backoffice;
- equipes de suporte, implantação e desenvolvimento.

O código não restringe tecnicamente o produto a uma única especialidade. Há campos como especialidade, registro profissional e tipos de atendimento, mas regras regulatórias específicas precisam ser avaliadas para cada profissão.

## Proposta funcional

O sistema disponibiliza:

- cadastro e acompanhamento administrativo de pacientes;
- agenda com recorrências, bloqueios, salas, lista de espera e telemedicina;
- agendamento online e portal do paciente;
- prontuário com conteúdo clínico criptografado e confidencialidade;
- controle financeiro da clínica, com recibos, repasses e pagamento online;
- comunicações com o paciente e notificações internas;
- emissão de documentos e formulários;
- relatórios gerenciais;
- Lia, assistente de IA que prepara rascunhos e propostas para o terapeuta revisar;
- planos, assinaturas e pagamentos via Asaas;
- backoffice em Django Admin/Unfold;
- trilha de auditoria para operações sensíveis.

Parte desses recursos só funciona com credenciais e infraestrutura configuradas. A situação de cada um está em [Funcionalidades](funcionalidades.md).

## Limite da proposta

A aplicação auxilia organização e registro. Ela não substitui julgamento clínico, avaliação jurídica, política institucional, consentimento adequado nem processo profissional de segurança da informação.

Implementação relacionada:

- `backend/apps/`
- `frontend/src/features/`
- `backend/config/urls.py`

[Voltar](README.md)
