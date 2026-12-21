import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import QueueIntegration from "./index";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

// Etapa 4-frontend: a lista mostra a integração Dialogflow existente como "(não suportado)" sem quebrar.
vi.mock("../../services/api", () => ({
  default: {
    get: vi.fn(async () => ({
      data: {
        queueIntegrations: [
          { id: 1, type: "typebot", name: "Typebot A", projectName: "", jsonContent: "", language: "", urlN8N: "" },
          { id: 5, type: "dialogflow", name: "Bot antigo", projectName: "", jsonContent: "", language: "", urlN8N: "" }
        ],
        hasMore: false
      }
    })),
    post: vi.fn(async () => ({ data: {} })),
    put: vi.fn(async () => ({ data: {} })),
    delete: vi.fn(async () => ({ data: {} }))
  }
}));
vi.mock("../../hooks/usePlans", () => ({
  default: () => ({ getPlanCompany: async () => ({ plan: { useIntegrations: true } }) })
}));
vi.mock("../../errors/toastError", () => ({ default: vi.fn() }));

const auth = { user: { companyId: 1, profile: "admin" } };
const socket = { getSocket: () => ({ on: vi.fn(), disconnect: vi.fn() }) };

describe("Lista de integrações: Dialogflow existente", () => {
  afterEach(() => {
    cleanup();
  });

  it("mostra a integração Dialogflow como não suportada e as outras normalmente, sem quebrar a tabela", async () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <SocketContext.Provider value={socket}>
            <QueueIntegration />
          </SocketContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Typebot A")).toBeInTheDocument();
    expect(screen.getByText("Bot antigo")).toBeInTheDocument();
    expect(screen.getByText("(não suportado)")).toBeInTheDocument();
    expect(screen.getAllByText("(não suportado)")).toHaveLength(1);
  });
});
