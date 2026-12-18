/**
 * Settings de CREDENCIAL. Quem não é admin não recebe o valor (GET /settings e broadcast por socket): recebe
 * value "" e `configured` (true/false). Chaves encontradas nos seeds e no frontend de Settings:
 * asaas (token), tokenixc (token IXC), clientsecretmkauth (secret), clientidmkauth (client id).
 * ipmkauth e ipixc são endereços de ERP, não credenciais: seguem visíveis.
 */
export const SENSITIVE_SETTING_KEYS: ReadonlySet<string> = new Set([
  "asaas",
  "tokenixc",
  "clientsecretmkauth",
  "clientidmkauth"
]);

export const isSensitiveSetting = (key: string): boolean => SENSITIVE_SETTING_KEYS.has(key);

/** Forma pública de um setting: credencial sem valor, com `configured`. Os demais saem como estão. */
export const toPublicSetting = <T extends { key: string; value?: string | null; toJSON?: () => any }>(
  setting: T
): Record<string, unknown> => {
  const plain: Record<string, any> = typeof setting.toJSON === "function" ? setting.toJSON() : { ...setting };
  if (!isSensitiveSetting(String(plain.key))) return plain;
  return { ...plain, value: "", configured: plain.value !== null && plain.value !== undefined && String(plain.value) !== "" };
};
