from django.urls import path

from apps.assistant.api.views import AssistantChatView, AssistantStatusView

urlpatterns = [
    path("status/", AssistantStatusView.as_view(), name="assistant-status"),
    path("chat/", AssistantChatView.as_view(), name="assistant-chat"),
]
