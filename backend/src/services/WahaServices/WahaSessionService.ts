import * as Sentry from "@sentry/node";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import WahaClient, { WahaSession } from "./WahaClient";
import {
  getWahaChatId,
  getWahaSessionName,
  mapWahaStatus
} from "./WahaUtils";

export const isWahaProvider = (whatsapp: Pick<Whatsapp, "provider">): boolean =>
  whatsapp.provider === "waha";

export { getWahaChatId, getWahaSessionName, mapWahaStatus };

const emitSession = async (whatsapp: Whatsapp): Promise<void> => {
  const io = getIO();
  io.to(`company-${whatsapp.companyId}-mainchannel`).emit(
    `company-${whatsapp.companyId}-whatsappSession`,
    { action: "update", session: whatsapp }
  );
};

export const updateWahaSession = async (
  whatsapp: Whatsapp,
  session: Partial<WahaSession>
): Promise<Whatsapp> => {
  const status = mapWahaStatus(session.status);
  const update: Record<string, unknown> = { status };

  if (status === "CONNECTED") {
    update.qrcode = "";
    update.retries = 0;
  }

  if (status !== "qrcode") {
    update.qrcode = "";
  }

  await whatsapp.update(update);
  await emitSession(whatsapp);
  return whatsapp;
};

const getSessionConfig = (whatsapp: Whatsapp): Record<string, unknown> => ({
  client: { deviceName: "Pratichat", browserName: "Chrome" },
  metadata: {
    "pratichat.companyId": String(whatsapp.companyId),
    "pratichat.whatsappId": String(whatsapp.id)
  },
  webhooks: [
    {
      url: process.env.WAHA_WEBHOOK_URL || "http://backend:8081/webhooks/waha",
      events: [
        "session.status",
        "message.any",
        "message.ack",
        "message.edited",
        "message.revoked",
        "message.reaction"
      ],
      ...(process.env.WAHA_WEBHOOK_SECRET
        ? {
            customHeaders: [
              {
                name: "X-WAHA-Webhook-Secret",
                value: process.env.WAHA_WEBHOOK_SECRET
              }
            ]
          }
        : {})
    }
  ],
  ignore: { status: true, groups: false, broadcast: true }
});

const ensureSession = async (
  client: WahaClient,
  whatsapp: Whatsapp
): Promise<WahaSession> => {
  const name = getWahaSessionName(whatsapp);
  try {
    return await client.getSession(name);
  } catch (error: any) {
    if (error?.response?.status !== 404) throw error;
    return client.createSession(name, getSessionConfig(whatsapp));
  }
};

export const startWahaSession = async (
  whatsapp: Whatsapp,
  _companyId: number
): Promise<void> => {
  const client = new WahaClient();
  const name = getWahaSessionName(whatsapp);

  await whatsapp.update({ status: "OPENING", qrcode: "" });
  await emitSession(whatsapp);

  try {
    await ensureSession(client, whatsapp);
    const session = await client.startSession(name);
    await updateWahaSession(whatsapp, session);

    if (session.status === "SCAN_QR_CODE") {
      const qrcode = await client.getQrCode(name);
      await whatsapp.update({ status: "qrcode", qrcode });
      await emitSession(whatsapp);
    }
  } catch (error) {
    await whatsapp.update({ status: "DISCONNECTED" });
    await emitSession(whatsapp);
    Sentry.captureException(error);
    throw error;
  }
};

export const resetWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  const client = new WahaClient();
  const name = getWahaSessionName(whatsapp);
  try {
    await client.logoutSession(name);
  } catch (error: any) {
    if (error?.response?.status !== 404) throw error;
  }
  await whatsapp.update({ status: "OPENING", qrcode: "" });
  await emitSession(whatsapp);
  await client.startSession(name);
};

export const stopWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  const client = new WahaClient();
  try {
    await client.stopSession(getWahaSessionName(whatsapp));
  } catch (error: any) {
    if (error?.response?.status !== 404) throw error;
  }
  await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
  await emitSession(whatsapp);
};

export const deleteWahaSession = async (whatsapp: Whatsapp): Promise<void> => {
  const client = new WahaClient();
  try {
    await client.deleteSession(getWahaSessionName(whatsapp));
  } catch (error: any) {
    if (error?.response?.status !== 404) throw error;
  }
};

export const getWahaClient = (): WahaClient => new WahaClient();
