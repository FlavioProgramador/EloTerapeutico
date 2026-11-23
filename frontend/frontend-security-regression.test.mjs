import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(path, "utf8");
}

test("tema global usa terracota acessível com neutros da marca", async () => {
  const layout = await source("./src/app/layout.tsx");
  const theme = await source("./src/app/orange-theme.css");
  const brand = await source("./src/features/landing/brand.tsx");
  const login = await source("./src/app/login/page.tsx");
  const register = await source("./src/app/register/page.tsx");

  assert.match(layout, /import "\.\/orange-theme\.css"/);
  // Laranja escurecido para contraste AA com texto branco e como cor de link;
  // o laranja vivo da marca fica só em preenchimentos (--brand).
  assert.match(theme, /--primary:\s*21 75% 40%/);
  assert.match(theme, /--brand:\s*23 76% 53%/);
  // Menu lateral claro, um tom abaixo do papel, como na landing.
  assert.match(theme, /--sidebar:\s*50 15% 92%/);
  assert.match(theme, /--color-green-500:\s*hsl\(var\(--primary\)\)/);
  assert.match(theme, /--color-emerald-500:\s*hsl\(var\(--primary\)\)/);
  // Escuro em carvão quente, não verde.
  assert.match(theme, /\.dark \{[^}]*--background:\s*60 6% 7%/);
  assert.match(brand, /bg-primary text-primary-foreground/);
  assert.doesNotMatch(brand, /177,57%|147,30%/);

  // Telas de acesso usam a moldura compartilhada e os tokens do tema.
  assert.match(login, /<AuthShell active="login"/);
  assert.match(register, /<AuthShell active="register"/);
  assert.doesNotMatch(login, /--color-primary|#f9f9f9/);
  assert.doesNotMatch(register, /--color-primary|#f9f9f9/);
  assert.doesNotMatch(login, /bg-sidebar|text-sidebar/);
  assert.doesNotMatch(register, /bg-sidebar|text-sidebar/);
});

test("landing tem paleta própria e só afirma o que o produto faz", async () => {
  const styles = await source("./src/features/landing/styles/landing.css");
  const hero = await source("./src/features/landing/components/hero.tsx");
  const facts = await source("./src/features/landing/components/facts.tsx");
  const privacy = await source("./src/features/landing/components/privacy.tsx");

  // Paleta fixa com prefixo próprio: não muda com o tema escuro do app.
  assert.match(styles, /\.lp \{[\s\S]*--lp-accent:\s*#e2712b/);
  assert.match(hero, /href="\/register"/);
  // Números são fatos do produto, nunca métricas de uso inventadas.
  assert.doesNotMatch(facts, /clínicas ativas|sessões registradas|35\.000|100\+/i);
  // A demonstração de sigilo segue a regra do backend: recepção e financeiro não leem o prontuário.
  assert.match(privacy, /locked = role !== "therapist"/);
});

test("navegação não utiliza pessoa fictícia como fallback", async () => {
  const sidebar = await source("./src/components/navigation/sidebar.tsx");

  assert.doesNotMatch(sidebar, /Juliana Martins/);
  assert.match(sidebar, /\|\| "Usuário"/);
  assert.doesNotMatch(sidebar, /text-\[(?:9|10|11)px\]/);
});

test("cadastro usa BFF e não persiste tokens no navegador", async () => {
  const register = await source("./src/app/register/page.tsx");
  const authService = await source(
    "./src/features/auth/services/auth.service.ts",
  );

  assert.match(register, /authService\.register/);
  assert.match(register, /safeInternalPath/);
  assert.doesNotMatch(register, /persistAuthTokens|persistAuthRole/);
  assert.doesNotMatch(register, /localStorage|sessionStorage/);
  assert.doesNotMatch(register, /response\.data\.tokens/);
  assert.match(authService, /"\/api\/auth\/register"/);
  assert.doesNotMatch(authService, /"\/api\/auth\/register\/"/);
});

test("detalhes e listas de pacientes minimizam dados por padrão", async () => {
  const patient = await source("./src/app/dashboard/patients/[id]/page.tsx");
  const list = await source(
    "./src/features/patients/components/patient-list-panel.tsx",
  );
  const detailPanel = await source(
    "./src/features/patients/components/patient-detail-panel.tsx",
  );
  const sidePanel = await source(
    "./src/features/patients/components/patient-side-panel.tsx",
  );

  assert.match(patient, /patient\.masked_cpf \|\| maskCpf/);
  assert.match(patient, /maskEmail\(patient\.email\)/);
  assert.match(patient, /maskPhone\(patient\.phone\)/);
  assert.match(patient, /maskAddress\(address\)/);
  assert.match(patient, /maskDate\(patient\.birth_date\)/);
  assert.match(list, /maskEmail\(patient\.email\)/);
  assert.match(list, /maskPhone\(patient\.phone\)/);
  assert.match(detailPanel, /maskEmail\(patient\.email\)/);
  assert.match(detailPanel, /maskPhone\(patient\.phone\)/);
  assert.match(sidePanel, /maskEmail\(patient\.email\)/);
  assert.match(sidePanel, /maskPhone\(patient\.phone\)/);
  assert.doesNotMatch(detailPanel, /latest_evolution\.summary/);
  assert.doesNotMatch(detailPanel, /document\.name/);
  assert.doesNotMatch(patient, /value=\{patient\.phone\}/);
  assert.doesNotMatch(patient, /value=\{patient\.email\}/);
  for (const content of [patient, list, detailPanel, sidePanel]) {
    assert.doesNotMatch(content, /text-\[(?:9|10|11)px\]/);
  }
});

test("prontuário usa tokens semânticos e tipografia legível", async () => {
  const overview = await source(
    "./src/features/records/components/record-overview.tsx",
  );

  assert.doesNotMatch(overview, /text-\[(?:9|10|11)px\]/);
  assert.doesNotMatch(overview, /(?:emerald|sky|violet|cyan|lime|rose)-/);
  assert.doesNotMatch(overview, /bg-gradient/);
  assert.match(overview, /bg-primary-soft/);
  assert.match(overview, /bg-success-soft/);
});

test("canais e notificações não exibem conteúdo interno diretamente", async () => {
  const modal = await source(
    "./src/features/communications/channel-configuration-modal.tsx",
  );
  const page = await source(
    "./src/features/communications/communications-page.tsx",
  );
  const bell = await source(
    "./src/features/communications/notification-bell.tsx",
  );

  assert.match(modal, /getPublicErrorMessage/);
  assert.match(modal, /getPublicIntegrationError/);
  assert.match(page, /getPublicIntegrationError/);
  assert.match(page, /maskRecipient/);
  assert.doesNotMatch(modal, /last_error\.message/);
  assert.doesNotMatch(page, /last_error\.message/);
  assert.doesNotMatch(modal, /Object\.values\(response/);
  assert.doesNotMatch(modal, /backend está na versão/);
  assert.doesNotMatch(bell, /notification\.message/);
  assert.doesNotMatch(bell, /notification\.title/);
  for (const content of [modal, page, bell]) {
    assert.doesNotMatch(content, /text-\[(?:9|10|11)px\]/);
  }
});

test("providers não suprimem globalmente erros do console", async () => {
  const providers = await source("./src/providers/providers.tsx");

  assert.doesNotMatch(providers, /console\.error\s*=/);
  assert.match(providers, /process\.env\.NODE_ENV === "development"/);
});

test("erros de comunicação usam a política pública central", async () => {
  const utilities = await source(
    "./src/features/communications/communications.utils.ts",
  );
  const shared = await source("./src/lib/utils.ts");

  assert.match(utilities, /getPublicErrorMessage/);
  assert.doesNotMatch(utilities, /response\?\.data/);
  assert.doesNotMatch(utilities, /firstErrorMessage/);
  assert.match(shared, /getPublicErrorMessage/);
  assert.doesNotMatch(shared, /response\.data/);
});

test("login social mantém tokens e identidades fora do navegador", async () => {
  const bff = await source("./src/lib/server/auth-bff.ts");
  const constants = await source("./src/lib/auth-constants.ts");
  const register = await source("./src/app/register/page.tsx");
  const registerRoute = await source("./src/app/api/auth/register/route.ts");
  const callback = await source("./src/app/api/auth/oauth/[provider]/callback/route.ts");
  const start = await source("./src/app/api/auth/oauth/[provider]/start/route.ts");

  // Cookies do fluxo social são HttpOnly e Lax (o provedor volta por GET de outro site).
  assert.match(bff, /export function setOAuthCookie[\s\S]*httpOnly: true[\s\S]*sameSite: "lax"/);
  // O proxy genérico não alcança as rotas OAuth do backend.
  assert.match(constants, /normalized\.startsWith\("auth\/oauth\/"\)/);
  // O token do cadastro social só sai do cookie; o que vier do navegador é descartado.
  assert.match(registerRoute, /delete payload\.social_signup/);
  assert.match(registerRoute, /readOAuthCookie\(request, OAUTH_PENDING_COOKIE\)/);
  assert.doesNotMatch(register, /social_signup|localStorage|sessionStorage/);
  // Só redireciona para os endereços oficiais dos provedores.
  assert.match(start, /accounts\.google\.com", "login\.microsoftonline\.com/);
  // O retorno grava a sessão em cookies e nunca põe tokens na URL.
  assert.match(callback, /setAuthCookies\(response, tokens\)/);
  assert.doesNotMatch(callback, /searchParams\.set\("(access|refresh|token)/);
});

test("verificação em duas etapas não entrega sessão antes do código", async () => {
  const loginRoute = await source("./src/app/api/auth/login/route.ts");
  const mfaRoute = await source("./src/app/api/auth/login/mfa/route.ts");
  const constants = await source("./src/lib/auth-constants.ts");
  const callback = await source("./src/app/api/auth/oauth/[provider]/callback/route.ts");

  // Senha certa com 2FA: só o desafio, em cookie HttpOnly; nada de tokens.
  assert.match(loginRoute, /mfaChallengeFrom\(payload\)[\s\S]*setOAuthCookie\(response, MFA_CHALLENGE_COOKIE/);
  // A troca do código por sessão só existe na rota própria, nunca pelo proxy genérico.
  assert.match(constants, /"auth\/login\/mfa"/);
  assert.match(mfaRoute, /setAuthCookies\(response, tokens\)[\s\S]*clearOAuthCookie\(response, MFA_CHALLENGE_COOKIE\)/);
  // Google/Microsoft também caem no desafio quando a conta tem 2FA.
  assert.match(callback, /status === "mfa_required"/);
});
