import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import Options from "./Options";

const updateMock = vi.fn(async () => ({}));

vi.mock("../../hooks/useSettings", () => ({
  default: () => ({ update: updateMock })
}));

const settings = [
  { key: "ipmkauth", value: "https://mk.exemplo.test" },
  { key: "clientidmkauth", value: "cliente-id-teste" },
  { key: "clientsecretmkauth", value: "segredo-teste" },
  { key: "asaas", value: "" }
];

describe("Settings: MK-Auth reativado", () => {
  beforeEach(() => {
    updateMock.mockClear();
  });

  // sem isto, a renderização de um teste sobra no DOM do seguinte
  afterEach(() => {
    cleanup();
  });

  it("mostra a aba MK-AUTH com os três campos preenchidos a partir dos settings", async () => {
    render(<Options settings={settings} />);

    expect(screen.getByText("MK-AUTH")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("https://mk.exemplo.test")).toBeInTheDocument();
    expect(screen.getByDisplayValue("cliente-id-teste")).toBeInTheDocument();
    expect(screen.getByLabelText("Ip Mk-Auth")).toBeInTheDocument();
    expect(screen.getByLabelText("Client Id")).toBeInTheDocument();
  });

  it("o Client Secret é campo de senha (não aparece em texto)", async () => {
    render(<Options settings={settings} />);
    await screen.findByDisplayValue("https://mk.exemplo.test");
    const secret = screen.getByLabelText("Client Secret");
    expect(secret).toHaveAttribute("type", "password");
    expect(secret).toHaveValue("segredo-teste");
  });

  it("alterar o IP grava o setting ipmkauth", async () => {
    render(<Options settings={settings} />);
    const ip = await screen.findByDisplayValue("https://mk.exemplo.test");
    fireEvent.change(ip, { target: { value: "https://mk2.exemplo.test" } });
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith({ key: "ipmkauth", value: "https://mk2.exemplo.test" });
    });
  });

  it("alterar o Client Id e o Client Secret grava os settings correspondentes", async () => {
    render(<Options settings={settings} />);
    await screen.findByDisplayValue("https://mk.exemplo.test");
    fireEvent.change(screen.getByLabelText("Client Id"), { target: { value: "novo-id" } });
    fireEvent.change(screen.getByLabelText("Client Secret"), { target: { value: "novo-segredo" } });
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith({ key: "clientidmkauth", value: "novo-id" });
      expect(updateMock).toHaveBeenCalledWith({ key: "clientsecretmkauth", value: "novo-segredo" });
    });
  });

  it("o bloco do IXC continua desativado (não aparece)", async () => {
    render(<Options settings={settings} />);
    await screen.findByDisplayValue("https://mk.exemplo.test");
    expect(screen.queryByLabelText("IP do IXC")).toBeNull();
    expect(screen.queryByText("IXC")).toBeNull();
  });

  it("Asaas segue na tela", async () => {
    render(<Options settings={settings} />);
    expect(screen.getByLabelText("Token Asaas")).toBeInTheDocument();
  });
});
