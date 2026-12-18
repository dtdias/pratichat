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
