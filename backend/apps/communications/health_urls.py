"""Rota pública de saúde da fila de envios, para monitores externos."""

from django.urls import path

from apps.communications.health import communications_queue_health

urlpatterns = [
    path("", communications_queue_health, name="health-communications-queue"),
]
