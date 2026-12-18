export const getWahaSessionName = (whatsapp: { id: number; companyId: number }): string =>
  `pratichat-${whatsapp.companyId}-${whatsapp.id}`;

// IDs de grupo antigos têm hífen ("5511…-1600…@g.us"): só se limpa o identificador
// de contato individual. IDs já completos (@g.us, @lid) são preservados.
export const getWahaChatId = (number: string, isGroup = false): string => {
  if (number.includes("@")) {
    const [identifier, domain] = number.split("@");
    if (domain === "g.us" || domain === "lid") {
      return `${identifier}@${domain}`;
    }
    return `${identifier.replace(/[^0-9]/g, "")}@${domain === "s.whatsapp.net" ? "c.us" : domain}`;
  }
  return `${number.replace(/[^0-9]/g, "")}@${isGroup ? "g.us" : "c.us"}`;
};

export const WAHA_SECRET_HEADER = "X-WAHA-Webhook-Secret";

export const WAHA_WEBHOOK_EVENTS = [
  "session.status",
  "message.any",
  "message.ack",
  "message.edited",
  "message.revoked",
  "message.reaction"
];

type WahaHeader = { name: string; value: string };
export type WahaWebhook = {
  url?: string;
  events?: string[];
  customHeaders?: WahaHeader[] | null;
  [key: string]: unknown;
};
type ConfigLike = Record<string, unknown> | null | undefined;

// Config desejada do Pratichat: só o webhook do Pratichat (WAHA_WEBHOOK_URL), metadata e ignore.
// Usada em POST (criação) e como "desired" no merge do PUT.
export const buildWahaSessionConfig = (
  whatsapp: { id: number; companyId: number },
  env: NodeJS.ProcessEnv = process.env
): Record<string, unknown> => ({
  client: { deviceName: "Pratichat", browserName: "Chrome" },
  metadata: {
    "pratichat.companyId": String(whatsapp.companyId),
    "pratichat.whatsappId": String(whatsapp.id)
  },
  webhooks: [
    {
      url: env.WAHA_WEBHOOK_URL || "http://backend:8081/webhooks/waha",
      events: [...WAHA_WEBHOOK_EVENTS],
      ...(env.WAHA_WEBHOOK_SECRET
        ? {
            customHeaders: [
              { name: WAHA_SECRET_HEADER, value: env.WAHA_WEBHOOK_SECRET }
            ]
          }
        : {})
    }
  ],
  ignore: { status: true, groups: false, broadcast: true }
});

// Webhook do Pratichat dentro de uma config desejada (sempre o primeiro, pois é o único).
export const getPratichatWebhook = (desired: ConfigLike): WahaWebhook | null => {
  const list = desired?.webhooks;
  return Array.isArray(list) && list[0] ? (list[0] as WahaWebhook) : null;
};

const webhooksOf = (config: ConfigLike): WahaWebhook[] =>
  Array.isArray(config?.webhooks) ? (config?.webhooks as WahaWebhook[]) : [];

// Merge para o PUT: preserva TODA a config existente na sessão (proxy, outros webhooks,
// ignore, engine, debug etc.). Só o webhook do Pratichat (mesma URL) é substituído na
// mesma posição; se não existir, é acrescentado. Metadata é mesclada por chave.
export const mergeWahaSessionConfig = (
  existing: ConfigLike,
  desired: Record<string, unknown>
): Record<string, unknown> => {
  const base: Record<string, unknown> = { ...(existing || {}) };
  const ours = getPratichatWebhook(desired);
  if (!ours) return base;

  const list = [...webhooksOf(base)];
  const index = list.findIndex(item => item && item.url === ours.url);
  if (index >= 0) list[index] = ours;
  else list.push(ours);

  return {
    ...base,
    client: base.client ?? desired.client,
    ignore: base.ignore ?? desired.ignore,
    metadata: {
      ...((base.metadata as Record<string, unknown>) || {}),
      ...((desired.metadata as Record<string, unknown>) || {})
    },
    webhooks: list
  };
};

// true se a sessão existente já tem o webhook do Pratichat (comparado pela URL, em qualquer
// posição) com os eventos, o segredo e a metadata desejados. Segredo antigo = fora de sincronia.
export const isWahaConfigInSync = (existing: ConfigLike, desired: ConfigLike): boolean => {
  const ours = getPratichatWebhook(desired);
  if (!ours) return true;

  const have = webhooksOf(existing).find(item => item && item.url === ours.url);
  if (!have) return false;

  const haveEvents = new Set(have.events || []);
  if (!(ours.events || []).every(event => haveEvents.has(event))) return false;

  const wantHeaders = ours.customHeaders || [];
  const haveHeaders = have.customHeaders || [];
  const hasHeader = (list: WahaHeader[], header: WahaHeader): boolean =>
    list.some(item => item.name === header.name && item.value === header.value);

  if (!wantHeaders.every(header => hasHeader(haveHeaders, header))) return false;

  // Segredo presente na sessão mas removido da config desejada: fora de sincronia.
  if (
    !haveHeaders.every(
      header =>
        header.name !== WAHA_SECRET_HEADER ||
        wantHeaders.some(item => item.name === WAHA_SECRET_HEADER)
    )
  ) {
    return false;
  }

  const wantMeta = (desired?.metadata as Record<string, unknown>) || {};
  const haveMeta = (existing?.metadata as Record<string, unknown>) || {};
  return Object.keys(wantMeta).every(key => haveMeta[key] === wantMeta[key]);
};

// Extrai o valor do QR de GET /api/{session}/auth/qr?format=raw ({ value }).
// Aceita string, JSON em string e formas alternativas; imagem base64 não é valor de QR.
export const extractWahaQrValue = (data: unknown): string => {
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("{")) {
      try {
        return extractWahaQrValue(JSON.parse(trimmed));
      } catch (_error) {
        return trimmed;
      }
    }
    return trimmed;
  }

  if (!data || typeof data !== "object") return "";
  const item = data as Record<string, unknown>;
  if (typeof item.mimetype === "string") return "";

  for (const key of ["value", "qr", "data"]) {
    if (typeof item[key] === "string" && (item[key] as string).length > 0) {
      return item[key] as string;
    }
  }
  return "";
};

// Motivo de FAILED quando o WAHA expõe data.reason (sessão ou payload do evento). Nunca contém segredo.
export const getWahaFailureReason = (
  session: { data?: unknown } | null | undefined
): string | null => {
  const data = session?.data as Record<string, unknown> | null | undefined;
  const reason = data?.reason ?? (session as Record<string, unknown> | null | undefined)?.reason;
  return typeof reason === "string" && reason.length > 0 ? reason : null;
};

export const mapWahaStatus = (status?: string): string => {
  switch (status) {
    case "WORKING":
      return "CONNECTED";
    case "SCAN_QR_CODE":
      return "qrcode";
    case "STARTING":
      return "OPENING";
    case "STOPPED":
      return "DISCONNECTED";
    case "FAILED":
    case "PASSKEY_REQUIRED":
    case "PASSKEY_CONFIRMATION_REQUIRED":
      return "DISCONNECTED";
    default:
      return "PENDING";
  }
};
