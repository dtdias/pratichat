import { buildIntegrationPayload } from "../integrations";
// integrations importa o logger (pino com transporte em worker): mockado para não deixar handle aberto
jest.mock("../../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
import {
  chatbotMenuText,
  isOutsideWindow,
  LRM,
  queueMenuText,
  queueOutOfHoursMessage,
  scheduleOfDay
} from "../menus";

/** Relógio fake para o formato do moment (format/hours/minutes/seconds). */
const at = (weekday: string, hh: number, mm: number, ss = 0) => ({
  format: (f: string) => (f === "dddd" ? weekday : ""),
  hours: () => hh,
  minutes: () => mm,
  seconds: () => ss
});

describe("textos de menu (modo texto)", () => {
  it("menu de filas: saudação + lista numerada, sem o '#'", () => {
    expect(queueMenuText("Oi", ["A", "B"])).toBe(`${LRM}Oi\n\n*[ 1 ]* - A\n*[ 2 ]* - B\n`);
  });

  it("chatbot raiz: opções + '# Menu inicial' (sem '0')", () => {
    expect(chatbotMenuText("Msg", [{ option: "1", title: "X" }], { isRoot: true })).toBe(
      `${LRM}Msg\n\n*[ 1 ]* - X\n\n*[ # ]* - Menu inicial`
    );
  });

  it("chatbot filho: opções + '0 Menu anterior' + '# Menu inicial'", () => {
    expect(chatbotMenuText("Msg", [{ option: "1", title: "X" }], { isRoot: false })).toBe(
      `${LRM}Msg\n\n*[ 1 ]* - X\n\n*[ 0 ]* - Menu anterior\n*[ # ]* - Menu inicial`
    );
  });
});

describe("expediente", () => {
  const monday = [{ weekdayEn: "monday", startTime: "08:00", endTime: "18:00" }];

  it("scheduleOfDay acha o dia; sem dia, horário vazio ou lista inválida: null", () => {
    expect(scheduleOfDay(monday, at("monday", 0, 0))).toEqual(monday[0]);
    expect(scheduleOfDay(monday, at("tuesday", 0, 0))).toBeNull();
    expect(scheduleOfDay([{ weekdayEn: "monday", startTime: "", endTime: "18:00" }], at("monday", 0, 0))).toBeNull();
    expect(scheduleOfDay(null, at("monday", 0, 0))).toBeNull();
  });

  it("isOutsideWindow: dentro/fora/limites e horário inválido não bloqueia", () => {
    expect(isOutsideWindow("08:00", "18:00", 8 * 60)).toBe(false);
    expect(isOutsideWindow("08:00", "18:00", 18 * 60)).toBe(false);
    expect(isOutsideWindow("08:00", "18:00", 7 * 60 + 59)).toBe(true);
    expect(isOutsideWindow("08:00", "18:00", 18 * 60 + 1)).toBe(true);
    expect(isOutsideWindow("xx", "18:00", 0)).toBe(false);
  });

  it("queueOutOfHoursMessage: mensagem só fora do horário; segundos contam como no moment", () => {
    const queue = { outOfHoursMessage: "Fechado", schedules: monday };
    expect(queueOutOfHoursMessage(queue, at("monday", 19, 0))).toBe("Fechado");
    expect(queueOutOfHoursMessage(queue, at("monday", 10, 0))).toBeNull();
    // 18:00:30 é depois de 18:00 (o legado usa moment.isAfter)
    expect(queueOutOfHoursMessage(queue, at("monday", 18, 0, 30))).toBe("Fechado");
    expect(queueOutOfHoursMessage(queue, at("monday", 18, 0, 0))).toBeNull();
    expect(queueOutOfHoursMessage({ outOfHoursMessage: "", schedules: monday }, at("monday", 19, 0))).toBeNull();
    expect(queueOutOfHoursMessage({ outOfHoursMessage: "Fechado", schedules: [] }, at("monday", 19, 0))).toBeNull();
    expect(queueOutOfHoursMessage(null, at("monday", 19, 0))).toBeNull();
  });
});

describe("DTO das integrações (formato novo)", () => {
  it("campos exatos, type 'chat' sem mídia, raw do provider preservado", () => {
    const raw = { event: "message", payload: { id: "M1" } };
    const payload = buildIntegrationPayload(
      {
        id: "M1",
        chatId: "5511999990000@c.us",
        fromMe: false,
        body: "oi",
        mediaType: null,
        hasMedia: false,
        quotedId: null,
        pushName: "Ana",
        participant: null,
        isGroup: false,
        timestamp: 1700000000,
        ack: 0,
        raw
      } as any,
      { id: 7, status: "pending", queueId: 2, userId: null },
      { id: 5, name: "Ana", number: "5511999990000", isGroup: false },
      12
    );
    expect(Object.keys(payload).sort()).toEqual(
      ["body", "chatId", "contact", "fromMe", "id", "media", "quotedId", "raw", "ticket", "timestamp", "type", "whatsappId"].sort()
    );
    expect(payload.type).toBe("chat");
    expect(payload.media).toBeNull();
    expect(payload.ticket).toEqual({ id: 7, status: "pending", queueId: 2, userId: null });
    expect(payload.raw).toBe(raw);
  });

  it("contact.isGroup é sempre booleano, mesmo quando o contato carregado não traz o campo", () => {
    const base = { id: 7, status: null, queueId: null, userId: null };
    const payload = buildIntegrationPayload({ id: "M2", chatId: "c", fromMe: false, body: "", mediaType: null, quotedId: null, timestamp: 1, raw: {} } as any, base, { id: 5, number: "1" } as any, 12);
    expect(payload.contact.isGroup).toBe(false);
    expect(payload.type).toBe("chat");
  });
});
