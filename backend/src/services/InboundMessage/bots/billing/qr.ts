import QRCode from "qrcode";

/**
 * QR do Pix gerado LOCALMENTE (pacote qrcode). O chart.googleapis.com (legado) respondeu 404 no teste da
 * etapa 3b-A: a API do Google foi descontinuada. O arquivo é temporário: quem chama apaga no finally.
 */
export const pixQrToPng = (file: string, payload: string): Promise<void> =>
  QRCode.toFile(file, payload, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 400 }).then(() => undefined);
