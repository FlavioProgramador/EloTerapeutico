"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, CircleCheck, Clock, TriangleAlert, UsersRound } from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

import { Card, CardHeader } from "./primitives";

export interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  href: string;
  tone: "bad" | "warn" | "brand";
  icon: "alert" | "clock" | "users";
}

const ICONS = { alert: TriangleAlert, clock: Clock, users: UsersRound };
const TONES = {
  bad: "bg-danger-soft text-danger",
  warn: "bg-warning-soft text-warning",
  brand: "bg-primary-soft text-primary",
};

export function AttentionList({ items }: { items: AttentionItem[] }) {
  const titleId = useId();
  const reduce = useReducedMotion();

  return (
    <Card aria-labelledby={titleId} className="flex flex-col pb-3">
      <CardHeader titleId={titleId} title="Precisa de atenção" description="Itens que dependem de você" />
      {items.length === 0 ? (
        <div className="flex flex-1 items-center gap-3 px-5 pt-5 text-sm text-muted-foreground">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-success-soft text-success">
            <CircleCheck aria-hidden="true" className="h-[17px] w-[17px]" />
          </span>
          Nada pendente por aqui.
        </div>
      ) : (
        <ul className="grid gap-1 px-3 pt-2.5">
          {items.map((item, index) => {
            const Icon = ICONS[item.icon];
            return (
              <motion.li
                key={item.id}
                initial={reduce ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.45, delay: 0.3 + index * 0.08 }}
              >
                <Link
                  href={item.href}
                  className="group grid grid-cols-[36px_minmax(0,1fr)_20px] items-center gap-3 rounded-xl px-2 py-2.5 transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("grid h-9 w-9 place-items-center rounded-[10px]", TONES[item.tone])}>
                    <Icon aria-hidden="true" className="h-[17px] w-[17px]" />
                  </span>
                  <span className="min-w-0">
                    <b className="block text-sm font-medium">{item.title}</b>
                    <small className="block truncate text-xs text-muted-foreground">{item.detail}</small>
                  </span>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="h-4 w-4 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
                  />
                </Link>
              </motion.li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
