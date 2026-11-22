"use client";

import { Bell, Mail, MessageCircle, Send, Smartphone } from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import type { CommunicationChannel, CommunicationStatus } from "./types";

export function statusTone(status: CommunicationStatus) {
  if (["delivered", "read", "responded"].includes(status))
    return "border-transparent bg-success-soft text-success";
  if (["failed", "expired"].includes(status))
    return "border-transparent bg-danger-soft text-danger";
  if (["scheduled", "queued", "processing"].includes(status))
    return "border-transparent bg-warning-soft text-warning";
  return "border-transparent bg-secondary text-muted-foreground";
}
export function channelIcon(channel: CommunicationChannel) {
  if (channel === "email") return Mail;
  if (channel === "in_app") return Bell;
  if (channel.startsWith("whatsapp")) return MessageCircle;
  return Smartphone;
}
export function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}
export function Metric({
  title,
  value,
  icon,
  detail,
}: {
  title: string;
  value: string | number;
  icon: typeof Send;
  detail: string;
}) {
  return <StatCard label={title} value={value} icon={icon} detail={detail} />;
}
