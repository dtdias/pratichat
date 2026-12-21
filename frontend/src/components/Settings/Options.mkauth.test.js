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

  it("o bloco do IXC voltou: IP e Token preenchidos e gravam os settings ipixc/tokenixc", async () => {
    const withIxc = [...settings, { key: "ipixc", value: "https://ixc.exemplo.test" }, { key: "tokenixc", value: "token-ixc-teste" }];
    render(<Options settings={withIxc} />);
    expect(screen.getByText("IXC")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("https://ixc.exemplo.test")).toBeInTheDocument();
    expect(screen.getByLabelText("IP do IXC")).toBeInTheDocument();
    expect(screen.getByLabelText("Token do IXC")).toBeInTheDocument();
    expect(screen.getByLabelText("Token do IXC")).toHaveAttribute("type", "password");
    fireEvent.change(screen.getByLabelText("IP do IXC"), { target: { value: "https://ixc2.exemplo.test" } });
    fireEvent.change(screen.getByLabelText("Token do IXC"), { target: { value: "novo-token" } });
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith({ key: "ipixc", value: "https://ixc2.exemplo.test" });
      expect(updateMock).toHaveBeenCalledWith({ key: "tokenixc", value: "novo-token" });
    });
  });

  it("Asaas segue na tela", async () => {
    render(<Options settings={settings} />);
    expect(screen.getByLabelText("Token Asaas")).toBeInTheDocument();
  });
});
