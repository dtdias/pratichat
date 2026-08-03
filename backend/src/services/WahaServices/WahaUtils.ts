export const getWahaSessionName = (whatsapp: { id: number; companyId: number }): string =>
  `pratichat-${whatsapp.companyId}-${whatsapp.id}`;

export const getWahaChatId = (number: string, isGroup = false): string => {
  if (number.includes("@")) {
    const [identifier, domain] = number.split("@");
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
