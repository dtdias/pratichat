/**
 * CPF/CNPJ da mensagem da 2ª via. Mesmas entradas do legado (pontos, traço, barra, espaço e vírgula saem),
 * validação pelos dígitos verificadores padrão (o legado validava com regra própria, equivalente para CPF).
 */

/** Só dígitos depois de tirar os separadores que o cliente costuma digitar. */
export const cleanDocument = (raw: string): string => (raw || "").replace(/[.\-\/ ,]/g, "").trim();

/** Mesmo critério do legado: só dígitos (sem sinal). */
export const isNumericText = (value: string): boolean => /^-?\d+$/.test(value);

const digitsValid = (digits: number[], weights: number[], verifierIndex: number): boolean => {
  const sum = weights.reduce((acc, w, i) => acc + digits[i] * w, 0);
  const rest = sum % 11;
  const expected = rest < 2 ? 0 : 11 - rest;
  return digits[verifierIndex] === expected;
};

export const isValidCpf = (doc: string): boolean => {
  if (!/^\d{11}$/.test(doc) || /^(\d)\1{10}$/.test(doc)) return false;
  const d = doc.split("").map(Number);
  return digitsValid(d, [10, 9, 8, 7, 6, 5, 4, 3, 2], 9) && digitsValid(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2], 10);
};

export const isValidCnpj = (doc: string): boolean => {
  if (!/^\d{14}$/.test(doc) || /^(\d)\1{13}$/.test(doc)) return false;
  const d = doc.split("").map(Number);
  return (
    digitsValid(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], 12) &&
    digitsValid(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], 13)
  );
};

export const isValidCpfCnpj = (doc: string): boolean => isValidCpf(doc) || isValidCnpj(doc);
