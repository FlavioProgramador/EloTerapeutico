from django.urls import path

from .views import HelpView, IdeasView, IdeaView, IdeaVoteView, NewsView

urlpatterns = [
    path("help/", HelpView.as_view(), name="support-help"),
    path("news/", NewsView.as_view(), name="support-news"),
    path("ideas/", IdeasView.as_view(), name="support-ideas"),
    path("ideas/<int:pk>/", IdeaView.as_view(), name="support-idea"),
    path("ideas/<int:pk>/vote/", IdeaVoteView.as_view(), name="support-idea-vote"),
]
