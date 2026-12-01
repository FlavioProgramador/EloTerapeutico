import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";

import { api } from "@/lib/api";

import type { Article, NewsItem } from "./support-rules";

export interface HelpContent {
  categories: Array<{ slug: string; title: string; description: string }>;
  articles: Article[];
  contact: { email: string; whatsapp: string };
}

export interface Idea {
  id: number;
  title: string;
  body: string;
  area: string;
  area_label: string;
  status: "pending" | "received" | "planned" | "developing" | "done" | "declined" | "rejected";
  status_label: string;
  reply: string;
  votes: number;
  voted: boolean;
  can_vote: boolean;
  created_on: string;
}

export interface IdeaPage {
  ideas: Idea[];
  has_more: boolean;
  mine: Idea[];
  areas: Array<{ value: string; label: string }>;
}

export interface IdeaFilters {
  status: "open" | "done" | "declined" | "all";
  order: "votes" | "recent";
  search: string;
}

const ideasKey = ["support", "ideas"] as const;
// O conteúdo muda só com uma nova versão do sistema.
const HOUR = 60 * 60 * 1000;

export function useHelp() {
  return useQuery({
    queryKey: ["support", "help"],
    queryFn: async () => (await api.get<HelpContent>("support/help/")).data,
    staleTime: HOUR,
  });
}

export function useNews() {
  return useQuery({
    queryKey: ["support", "news"],
    queryFn: async () => (await api.get<{ news: NewsItem[] }>("support/news/")).data.news,
    staleTime: HOUR,
  });
}

export function useIdeas(filters: IdeaFilters) {
  return useInfiniteQuery({
    queryKey: [...ideasKey, filters],
    queryFn: async ({ pageParam }) => (await api.get<IdeaPage>("support/ideas/", { params: { ...filters, page: pageParam } })).data,
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.has_more ? pages.length + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

/** Ideias parecidas com o que a pessoa está escrevendo. */
export function useSimilarIdeas(search: string) {
  return useQuery({
    queryKey: ["support", "similar", search],
    queryFn: async () => (await api.get<IdeaPage>("support/ideas/", { params: { status: "all", search } })).data.ideas.slice(0, 3),
    enabled: search.length >= 4,
  });
}

export function useIdeaActions() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ideasKey });
  const submit = useMutation({
    mutationFn: async (payload: { title: string; body: string; area: string }) => {
      await api.post("support/ideas/", payload);
    },
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`support/ideas/${id}/`);
    },
    onSuccess: refresh,
  });
  const vote = useMutation({
    mutationFn: async (idea: Idea) =>
      idea.voted
        ? (await api.delete<Idea>(`support/ideas/${idea.id}/vote/`)).data
        : (await api.post<Idea>(`support/ideas/${idea.id}/vote/`, {})).data,
    // Atualiza no lugar: reordenar a lista na hora faria o cartão fugir do cursor.
    onSuccess: (updated) => {
      client.setQueriesData<InfiniteData<IdeaPage>>({ queryKey: ideasKey }, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                ideas: page.ideas.map((row) => (row.id === updated.id ? updated : row)),
              })),
            }
          : data,
      );
      void client.invalidateQueries({ queryKey: ["support", "similar"] });
    },
  });
  return { submit, withdraw, vote };
}
