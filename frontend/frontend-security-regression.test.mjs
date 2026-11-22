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

  assert.match(login, /src="\/login_illustration\.svg"/);
  assert.match(register, /src="\/register_illustration\.svg"/);
  assert.match(login, /bg-primary\/8/);
  assert.match(register, /bg-primary\/8/);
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
