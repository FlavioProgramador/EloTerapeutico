"""Mais cinco modelos na biblioteca: contrato, TCLE, recibo, atestado e termo para menor.

São pontos de partida editáveis: o profissional copia para a clínica e ajusta.
Nenhum deles pede diagnóstico; o atestado deixa isso explícito. O recibo usa a
sessão (data e valor), por isso sai pela sessão realizada na agenda.
"""

from django.db import migrations

LIBRARY_TEMPLATES = [
    {
        "name": "Contrato Terapêutico",
        "description": "Combinados do acompanhamento: frequência, valor, faltas, sigilo e encerramento.",
        "category": "Contrato",
        "document_type": "other",
        "specialty": "",
        "content": (
            "# Contrato terapêutico\n\n"
            "Este contrato registra os combinados entre **{{paciente.nome_completo}}** e "
            "{{profissional.nome}}, {{profissional.registro_profissional}}, para o acompanhamento em "
            "{{clinica.nome}}.\n\n"
            "## Sessões\n\n"
            "As sessões acontecem [frequência, por exemplo: uma vez por semana], com duração de "
            "[duração] minutos, no formato [presencial ou online].\n\n"
            "## Valor e pagamento\n\n"
            "O valor de cada sessão é de [valor], pago [forma e prazo de pagamento]. "
            "O reajuste, quando houver, será combinado com antecedência.\n\n"
            "## Faltas e remarcações\n\n"
            "Remarcações pedidas com pelo menos [prazo] horas de antecedência não são cobradas. "
            "Faltas sem aviso nesse prazo [são ou não são] cobradas.\n\n"
            "## Sigilo\n\n"
            "O conteúdo das sessões é sigiloso, conforme o código de ética da profissão. O sigilo só "
            "pode ser quebrado nas situações previstas em lei e no código de ética.\n\n"
            "## Encerramento\n\n"
            "O acompanhamento pode ser encerrado por qualquer uma das partes. Recomenda-se uma sessão "
            "de fechamento.\n\n"
            "{{documento.local_emissao}}, {{documento.data_emissao}}.\n\n"
            "Paciente ou responsável: ______________________________\n\n"
            "Profissional: {{profissional.nome}}"
        ),
    },
    {
        "name": "Termo de Consentimento Livre e Esclarecido (TCLE)",
        "description": "Consentimento para o atendimento, com o que ele envolve e o direito de desistir.",
        "category": "Termo",
        "document_type": "consent",
        "specialty": "",
        "content": (
            "# Termo de consentimento livre e esclarecido\n\n"
            "Eu, **{{paciente.nome_completo}}**, declaro que recebi de {{profissional.nome}}, "
            "{{profissional.registro_profissional}}, as informações sobre o atendimento que vou "
            "iniciar e que pude tirar minhas dúvidas.\n\n"
            "## O que fui informado(a)\n\n"
            "- O objetivo e a forma do atendimento: [descreva de forma simples].\n"
            "- Que as informações compartilhadas são sigilosas e ficam registradas em prontuário "
            "protegido.\n"
            "- Que meus dados pessoais são tratados conforme a Lei Geral de Proteção de Dados (LGPD), "
            "apenas para o atendimento.\n"
            "- Que posso fazer perguntas a qualquer momento e desistir do atendimento quando quiser, "
            "sem prejuízo.\n\n"
            "Concordo, de forma livre e esclarecida, em participar do atendimento.\n\n"
            "{{documento.local_emissao}}, {{documento.data_emissao}}.\n\n"
            "Assinatura: ______________________________"
        ),
    },
    {
        "name": "Recibo de Sessão",
        "description": "Recibo do valor de uma sessão realizada. Emita pela sessão na agenda.",
        "category": "Recibo",
        "document_type": "receipt",
        "specialty": "",
        "content": (
            "# Recibo\n\n"
            "Recebi de **{{paciente.nome_completo}}**, CPF {{paciente.cpf}}, a quantia de "
            "**{{sessao.valor}}**, referente à sessão de atendimento realizada em {{sessao.data}}, "
            "das {{sessao.horario}} ({{sessao.modalidade}}).\n\n"
            "{{documento.local_emissao}}, {{documento.data_emissao}}.\n\n"
            "{{profissional.nome}} — {{profissional.registro_profissional}}"
        ),
    },
    {
        "name": "Atestado sem Diagnóstico",
        "description": "Justifica ausência ou afastamento sem informar diagnóstico, preservando o sigilo.",
        "category": "Atestado",
        "document_type": "certificate",
        "specialty": "",
        "content": (
            "# Atestado\n\n"
            "Atesto, para fins de justificativa, que **{{paciente.nome_completo}}** necessita afastar-se "
            "de suas atividades [escolares, de trabalho ou outras] por [número] dia(s), a partir de "
            "[data].\n\n"
            "Este atestado não informa diagnóstico, em respeito ao sigilo profissional. Informações "
            "adicionais só serão prestadas a pedido do próprio paciente.\n\n"
            "{{documento.local_emissao}}, {{documento.data_emissao}}.\n\n"
            "{{profissional.nome}} — {{profissional.registro_profissional}}"
        ),
    },
    {
        "name": "Termo de Autorização para Atendimento de Menor",
        "description": "Autorização do responsável legal para o atendimento de criança ou adolescente.",
        "category": "Termo",
        "document_type": "consent",
        "specialty": "",
        "content": (
            "# Termo de autorização para atendimento de menor\n\n"
            "Eu, **{{paciente.responsavel_nome}}**, [CPF do responsável], responsável legal por "
            "**{{paciente.nome_completo}}**, nascido(a) em {{paciente.data_nascimento}}, autorizo o "
            "atendimento com {{profissional.nome}}, {{profissional.registro_profissional}}, em "
            "{{clinica.nome}}.\n\n"
            "## Combinados\n\n"
            "- O conteúdo das sessões é sigiloso. Aos responsáveis serão repassadas as informações "
            "necessárias para o cuidado, sem expor o que a criança ou o adolescente confiar em sessão.\n"
            "- Os responsáveis podem pedir reuniões de orientação.\n"
            "- A autorização pode ser revogada a qualquer momento.\n\n"
            "{{documento.local_emissao}}, {{documento.data_emissao}}.\n\n"
            "Responsável: ______________________________"
        ),
    },
]


def seed(apps, schema_editor):
    DocumentTemplate = apps.get_model("documents", "DocumentTemplate")
    for payload in LIBRARY_TEMPLATES:
        DocumentTemplate.objects.update_or_create(
            owner=None,
            name=payload["name"],
            defaults={
                **payload,
                "is_library_template": True,
                "status": "active",
                "requires_signature": True,
                "include_professional_identification": True,
                "include_clinic_identification": True,
            },
        )


def unseed(apps, schema_editor):
    DocumentTemplate = apps.get_model("documents", "DocumentTemplate")
    DocumentTemplate.objects.filter(
        owner=None,
        is_library_template=True,
        name__in=[item["name"] for item in LIBRARY_TEMPLATES],
    ).delete()


class Migration(migrations.Migration):
    dependencies = [("documents", "0008_session_attendance_library")]

    operations = [migrations.RunPython(seed, unseed)]
