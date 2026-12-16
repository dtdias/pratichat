import React from "react";
import { render } from "@testing-library/react";
import { alpha, createTheme, ThemeProvider } from "@material-ui/core/styles";
import { describe, expect, it, vi } from "vitest";
import ChatMessages from "./ChatMessages";
import { AuthContext } from "../../context/Auth/AuthContext";
import { getDesignTokens } from "../../design/tokens";

vi.mock("../../services/api", () => ({ default: { post: vi.fn() } }));
vi.mock("../../hooks/useDate", () => ({
  useDate: () => ({ datetimeToClient: () => "16/12/2026 10:00" }),
}));

// paleta montada a partir dos tokens reais (mesmos valores do App.js)
const buildTheme = (mode) => {
  const design = getDesignTokens(mode);
  return createTheme({
    palette: {
      type: mode,
      primary: { main: design.colors.primary },
      chatlist: design.colors.cloud,
      boxlist: design.colors.fog,
    },
  });
};

const messages = [
  {
    id: 1,
    senderId: 2,
    message: "oi",
    createdAt: "2026-12-16T10:00:00Z",
    sender: { name: "Ana" },
  },
  {
    id: 2,
    senderId: 1,
    message: "tudo bem?",
    createdAt: "2026-12-16T10:01:00Z",
    sender: { name: "Bruno" },
  },
];

const renderWithMode = (mode) => {
  const theme = buildTheme(mode);
  return render(
    <ThemeProvider theme={theme}>
      <AuthContext.Provider value={{ user: { id: 1 } }}>
        <ChatMessages
          chat={{ id: 1, users: [{ userId: 1, unreads: 0 }] }}
          messages={messages}
          handleSendMessage={() => {}}
          handleLoadMore={() => {}}
          scrollToBottomRef={{ current: null }}
          pageInfo={{ hasMore: false }}
          loading={false}
        />
      </AuthContext.Provider>
    </ThemeProvider>
  );
};

const collectCss = () =>
  Array.from(document.querySelectorAll("style"))
    .map((s) => s.textContent)
    .join("\n");

describe("ChatMessages bubbles", () => {
  it.each(["light", "dark"])(
    "uses theme tokens instead of fixed blue/green (%s)",
    (mode) => {
      const tokens = getDesignTokens(mode).colors;
      const { container, unmount } = renderWithMode(mode);
      const css = collectCss();

      // guarda: nenhuma cor fixa antiga nos baloes
      expect(css).not.toMatch(/blue|green/);

      // balao recebido: superficie neutra do tema (boxlist = fog)
      expect(css).toContain(tokens.fog);
      // balao enviado: alpha(primary.main, 0.16) calculado, nao fixo
      expect(css).toContain(alpha(tokens.primary, 0.16));

      expect(container.textContent).toContain("Ana");
      expect(container.textContent).toContain("Bruno");

      unmount();
    }
  );
});
