import { wrapEmitter } from "../socket";

const KEY = "TEST-OPENAI-nao-vazar-e1";
const N8N = "https://n8n.exemplo.test/webhook/abc?token=TEST-N8N-nao-vazar-e2";
const TOKEN = "TEST-WPP-TOKEN-nao-vazar-e3";

/** io falso: registra cada emit com a sala e o payload que realmente sai */
const fakeIO = () => {
  const sent: Array<{ rooms: string[]; event: string; payload: any }> = [];
  const operator = (rooms: string[]) => ({
    to: (...more: string[]) => operator([...rooms, ...more]),
    emit: (event: string, ...args: any[]) => {
      sent.push({ rooms, event, payload: args[0] });
    }
  });
  const io: any = {
    to: (...rooms: string[]) => operator(rooms),
    emit: (event: string, ...args: any[]) => sent.push({ rooms: [], event, payload: args[0] }),
    engine: { clientsCount: 3 }
  };
  return { io, sent };
};

describe("fachada de emit: todo payload que sai do socket fica sem segredo", () => {
  it("io.to(sala).emit com ticket: prompt e integração mascarados", () => {
    const { io, sent } = fakeIO();
    wrapEmitter(io).to("company-1-ticket").emit("company-1-ticket", {
      action: "update",
      ticket: { id: 1, queue: { prompt: { id: 2, apiKey: KEY }, queueIntegrations: [{ id: 3, urlN8N: N8N }] } }
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].rooms).toEqual(["company-1-ticket"]);
    const text = JSON.stringify(sent[0].payload);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("TEST-N8N-nao-vazar-e2");
    expect(sent[0].payload.ticket.queue.prompt.apiKeyConfigured).toBe(true);
  });

  it("io.emit global e encadeamento to().to().emit: também passam pela máscara", () => {
    const { io, sent } = fakeIO();
    const wrapped = wrapEmitter(io);
    wrapped.emit("whatsappSession", { action: "update", session: { id: 5, token: TOKEN, provider: "stable", session: "creds" } });
    wrapped.to("a").to("b").emit("x", { message: { ticket: { queue: { prompt: { apiKey: KEY } } } } });
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
    expect(JSON.stringify(sent)).not.toContain(KEY);
    expect(sent[1].rooms).toEqual(["a", "b"]);
  });

  it("propriedades comuns (ex.: engine) continuam acessíveis", () => {
    const { io } = fakeIO();
    expect(wrapEmitter(io).engine.clientsCount).toBe(3);
  });
});
