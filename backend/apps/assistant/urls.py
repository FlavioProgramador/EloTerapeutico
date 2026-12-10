from django.urls import path

from apps.assistant.api.clinical_draft_views import (
    AnamnesisSummaryView,
    ClinicalDraftsSettingView,
    EvolutionDraftView,
)
from apps.assistant.api.views import (
    AssistantActionView,
    AssistantBriefingView,
    AssistantChatView,
    AssistantConversationDetailView,
    AssistantConversationListView,
    AssistantStatusView,
    AssistantStreamView,
    AssistantUsageView,
    AssistantWeeklyView,
)

urlpatterns = [
    path("status/", AssistantStatusView.as_view(), name="assistant-status"),
    path("chat/", AssistantChatView.as_view(), name="assistant-chat"),
    path("chat/stream/", AssistantStreamView.as_view(), name="assistant-chat-stream"),
    path("briefing/", AssistantBriefingView.as_view(), name="assistant-briefing"),
    path("usage/", AssistantUsageView.as_view(), name="assistant-usage"),
    path("weekly/", AssistantWeeklyView.as_view(), name="assistant-weekly"),
    path("clinical-drafts/", ClinicalDraftsSettingView.as_view(), name="assistant-clinical-drafts"),
    path("evolution-draft/", EvolutionDraftView.as_view(), name="assistant-evolution-draft"),
    path("anamnesis-summary/", AnamnesisSummaryView.as_view(), name="assistant-anamnesis-summary"),
    path(
        "conversations/<uuid:conversation_id>/messages/<int:message_id>/actions/<str:action_id>/",
        AssistantActionView.as_view(),
        name="assistant-action",
    ),
    path("conversations/", AssistantConversationListView.as_view(), name="assistant-conversations"),
    path(
        "conversations/<uuid:conversation_id>/",
        AssistantConversationDetailView.as_view(),
        name="assistant-conversation-detail",
    ),
]
