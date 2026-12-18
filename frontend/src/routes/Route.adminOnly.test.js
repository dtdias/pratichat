import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Switch, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import Route from "./Route";
import { AuthContext } from "../context/Auth/AuthContext";

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
};

const renderAt = (path, auth) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth}>
        <Switch>
          <Route exact path="/" component={() => <div>tela inicial</div>} isPrivate />
          <Route exact path="/settings" component={() => <div>tela de configurações</div>} isPrivate adminOnly />
        </Switch>
        <LocationProbe />
      </AuthContext.Provider>
    </MemoryRouter>
  );

describe("rota /settings é só para admin (pela URL)", () => {
  // sem isto, a renderização de um teste sobra no DOM do seguinte
  afterEach(() => {
    cleanup();
  });

  it("atendente que digita /settings é redirecionado para a inicial e a tela não aparece", () => {
    renderAt("/settings", { isAuth: true, loading: false, user: { id: 2, profile: "user" } });
    expect(screen.queryByText("tela de configurações")).toBeNull();
    expect(screen.getByText("tela inicial")).toBeInTheDocument();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/");
  });

  it("supervisor também é redirecionado (só admin)", () => {
    renderAt("/settings", { isAuth: true, loading: false, user: { id: 3, profile: "supervisor" } });
    expect(screen.queryByText("tela de configurações")).toBeNull();
  });

  it("admin entra na tela", () => {
    renderAt("/settings", { isAuth: true, loading: false, user: { id: 1, profile: "admin" } });
    expect(screen.getByText("tela de configurações")).toBeInTheDocument();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/settings");
  });

  it("enquanto o usuário carrega, a tela não renderiza (sem vazamento antes da checagem)", () => {
    renderAt("/settings", { isAuth: true, loading: true, user: {} });
    expect(screen.queryByText("tela de configurações")).toBeNull();
  });

  it("rota privada comum continua aberta para qualquer perfil", () => {
    renderAt("/", { isAuth: true, loading: false, user: { id: 2, profile: "user" } });
    expect(screen.getByText("tela inicial")).toBeInTheDocument();
  });
});
