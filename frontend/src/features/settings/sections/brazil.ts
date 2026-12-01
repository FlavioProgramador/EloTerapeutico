import type { TaxRegime } from "../clinic";

export const TAX_REGIMES: Array<[TaxRegime, string]> = [
  ["", "Selecione"],
  ["individual", "Pessoa física (autônomo)"],
  ["mei", "MEI"],
  ["simples", "Simples Nacional"],
  ["presumed", "Lucro presumido"],
  ["real", "Lucro real"],
];

export const BRAZIL_TIMEZONES: Array<[string, string]> = [
  ["America/Sao_Paulo", "Brasília (SP, RJ, MG, Sul, GO, DF, BA, NE)"],
  ["America/Manaus", "Amazonas (Manaus)"],
  ["America/Cuiaba", "Mato Grosso (Cuiabá)"],
  ["America/Campo_Grande", "Mato Grosso do Sul (Campo Grande)"],
  ["America/Porto_Velho", "Rondônia (Porto Velho)"],
  ["America/Boa_Vista", "Roraima (Boa Vista)"],
  ["America/Rio_Branco", "Acre (Rio Branco)"],
  ["America/Belem", "Pará e Amapá (Belém)"],
  ["America/Fortaleza", "Ceará, RN, PB e PI (Fortaleza)"],
  ["America/Recife", "Pernambuco (Recife)"],
  ["America/Maceio", "Alagoas e Sergipe (Maceió)"],
  ["America/Bahia", "Bahia (Salvador)"],
  ["America/Araguaina", "Tocantins (Araguaína)"],
  ["America/Noronha", "Fernando de Noronha"],
];

export const STATES = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
