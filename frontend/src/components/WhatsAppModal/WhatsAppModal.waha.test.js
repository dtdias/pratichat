import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WhatsAppModal from "./index";
import api from "../../services/api";

// Etapa 4-frontend: o modal de conexão só cria WAHA; conexão legada existente mostra o aviso de migração.
const apiGet = vi.fn();
vi.mock("../../services/api", () => ({
  default: { get: (...args) => apiGet(...args), post: vi.fn(async () => ({ data: {} })), put: vi.fn(async () => ({ data: {} })) }
}));
vi.mock("../../errors/toastError", () => ({ default: vi.fn() }));
vi.mock("../QueueSelect", () => ({ default: () => null }));

// /prompt vem como { prompts: [] }; /queue como lista; a conexão pelo id
const answer = (map) => (url) => {
  if (map[url] !== undefined) return Promise.resolve({ data: map[url] });
  if (url === "/prompt") return Promise.resolve({ data: { prompts: [] } });
  return Promise.resolve({ data: [] });
};

describe("WhatsAppModal: provedor só WAHA", () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("conexão nova: provedor fixo em WAHA, sem opções stable/beta e sem aviso de legada", async () => {
    apiGet.mockImplementation(answer({}));
    render(<WhatsAppModal open onClose={() => {}} />);

    expect(await screen.findByLabelText("Provedor")).toHaveValue("WAHA (GOWS)");
    expect(screen.queryByText("Baileys (legado)")).toBeNull();
    expect(screen.queryByText("Baileys beta (legado)")).toBeNull();
    expect(screen.queryByText("Conexão legada: migre para WAHA")).toBeNull();
  });

  it("conexão legada existente (provider stable): mostra o aviso 'Conexão legada: migre para WAHA'", async () => {
    apiGet.mockImplementation(answer({ "whatsapp/7?session=0": { id: 7, name: "Antiga", provider: "stable", queues: [] } }));
    render(<WhatsAppModal open onClose={() => {}} whatsAppId={7} />);

    expect(await screen.findByText("Conexão legada: migre para WAHA")).toBeInTheDocument();
    expect(screen.getByLabelText("Provedor")).toHaveValue("WAHA (GOWS)");
  });

  it("criar pelo modal envia provider waha (sem opção de Baileys)", async () => {
    apiGet.mockImplementation(answer({}));
    render(<WhatsAppModal open onClose={() => {}} />);

    await screen.findByLabelText("Provedor");
    fireEvent.change(document.querySelector('input[name="name"]'), { target: { value: "Nova WAHA" } });
    fireEvent.click(document.querySelector('button[type="submit"]'));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/whatsapp", expect.objectContaining({ provider: "waha", name: "Nova WAHA" })));
  });

  it("conexão WAHA existente: sem aviso", async () => {
    apiGet.mockImplementation(answer({ "whatsapp/3?session=0": { id: 3, name: "Nova", provider: "waha", queues: [] } }));
    render(<WhatsAppModal open onClose={() => {}} whatsAppId={3} />);

    await screen.findByDisplayValue("Nova");
    expect(screen.queryByText("Conexão legada: migre para WAHA")).toBeNull();
  });
});
