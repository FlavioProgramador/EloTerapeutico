import assert from "node:assert/strict";
import test from "node:test";

import { contrast, fillText, footerTexts, headerTexts, isColor, lowContrast, unknownVariables } from "./src/features/settings/document-branding-rules.ts";

const variables = { clinica: "Espaço Fictício", endereco: "Rua Fictícia, 10", telefone: "", razao_social: "Ltda", cnpj: "", data: "30/11/2026" };
const config = {
  title: "", show_address: true, show_phone: true, header_lines: [], footer_lines: [], page_numbers: false,
  header_color: "#1E1E3C", header_band: false, header_band_color: "#EEF0F7", title_color: "#1E1E3C", footer_color: "#646478",
};

test("variável vazia some com o separador, como no PDF", () => {
  assert.equal(fillText("{clinica} · {telefone} · {endereco}", variables), "Espaço Fictício · Rua Fictícia, 10");
  assert.equal(fillText("{telefone}", variables), "");
  assert.equal(fillText("{desconhecida}", variables), "{desconhecida}");
});

test("cabeçalho usa o nome da clínica e pula o que está vazio", () => {
  const header = headerTexts({ ...config, header_lines: ["CNPJ {cnpj}", "{data}"] }, variables);
  assert.equal(header.title, "Espaço Fictício");
  assert.deepEqual(header.lines, ["Rua Fictícia, 10", "CNPJ", "30/11/2026"]);
});

test("rodapé numera as páginas", () => {
  assert.deepEqual(footerTexts({ ...config, footer_lines: ["Folha {pagina}"], page_numbers: true }, variables), ["Folha 1", "Página 1 de 1"]);
});

test("página só existe no rodapé", () => {
  assert.deepEqual(unknownVariables("{clinica} {pagina} {senha}", ["clinica"]), ["pagina", "senha"]);
});

test("cor inválida e pouco contraste são percebidos", () => {
  assert.ok(isColor("#1E1E3C") && !isColor("#1E1") && !isColor("red"));
  assert.ok(Math.abs(contrast("#000000", "#FFFFFF") - 21) < 0.01);
  assert.deepEqual(lowContrast(config), []);
  assert.deepEqual(lowContrast({ ...config, footer_color: "#EEEEEE", header_band: true, header_band_color: "#1E1E3C" }), ["cabeçalho", "rodapé"]);
});
