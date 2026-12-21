import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QueueIntegration from "./index";

// Etapa 4-frontend: Dialogflow sem handler no backend. Não se cria; a existente aparece como não suportada
// e não pode ser salva. O formulário novo sai com o tipo padrão (typebot).
const apiGet = vi.fn();
vi.mock("../../services/api", () => ({
  default: { get: (...args) => apiGet(...args), post: vi.fn(async () => ({ data: {} })), put: vi.fn(async () => ({ data: {} })) }
}));
vi.mock("../../errors/toastError", () => ({ default: vi.fn() }));

const existingDialogflow = {
  id: 5,
  type: "dialogflow",
  name: "Bot antigo",
  projectName: "",
  jsonContent: "",
  language: "",
  urlN8N: "",
  typebotDelayMessage: 1000
};

const submitButton = () => document.querySelector('button[type="submit"]');

describe("QueueIntegrationModal: Dialogflow não suportado", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(() => Promise.resolve({ data: existingDialogflow }));
  });

  afterEach(() => {
    cleanup();
  });

  it("criação: a opção DialogFlow não aparece no seletor de tipo", async () => {
    apiGet.mockImplementation(() => Promise.resolve({ data: {} }));
    render(<QueueIntegration open onClose={() => {}} />);

    fireEvent.mouseDown(document.getElementById("type"));

    expect(await screen.findByText("N8N")).toBeInTheDocument();
    expect(screen.getByText("WebHooks")).toBeInTheDocument();
    expect(screen.queryByText("DialogFlow")).toBeNull();
    expect(screen.queryByText("Dialogflow (não suportado)")).toBeNull();
  });

  it("criação: formulário novo começa em Typebot e o botão de salvar fica habilitado", async () => {
    apiGet.mockImplementation(() => Promise.resolve({ data: {} }));
    render(<QueueIntegration open onClose={() => {}} />);

    expect(await screen.findByText("Typebot")).toBeInTheDocument();
    expect(screen.queryByText(/Dialogflow não suportado/)).toBeNull();
    expect(submitButton()).not.toBeDisabled();
  });

  it("integração Dialogflow existente: aparece como não suportada e não pode ser salva", async () => {
    render(<QueueIntegration open onClose={() => {}} integrationId={5} />);

    expect(await screen.findByText(/Dialogflow não suportado/)).toBeInTheDocument();
    expect(screen.getByText("Dialogflow (não suportado)")).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    expect(apiGet).toHaveBeenCalledWith("/queueIntegration/5");
  });
});
