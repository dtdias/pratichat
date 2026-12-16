import React from "react";
import { render } from "@testing-library/react";
import { createTheme, ThemeProvider } from "@material-ui/core/styles";
import { MemoryRouter, Route } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ChatList from "./ChatList";
import { AuthContext } from "../../context/Auth/AuthContext";

vi.mock("../../services/api", () => ({ default: { post: vi.fn() } }));
vi.mock("../../hooks/useDate", () => ({
  useDate: () => ({ datetimeToClient: () => "16/12/2026 10:00" }),
}));

const chats = [
  {
    id: 1,
    uuid: "uuid-a",
    title: "Equipe Vendas",
    ownerId: 1,
    lastMessage: "x",
    updatedAt: "2026-12-16T10:00:00Z",
    users: [{ userId: 1, unreads: 0 }],
  },
  {
    id: 2,
    uuid: "uuid-b",
    title: "Suporte",
    ownerId: 2,
    lastMessage: "",
    updatedAt: "2026-12-16T10:00:00Z",
    users: [{ userId: 1, unreads: 0 }],
  },
];

describe("ChatList", () => {
  it("aplica listItemActive somente ao item da rota", () => {
    const theme = createTheme({
      palette: { type: "light", chatlist: "#F7F7F7", boxlist: "#E8E8E8" },
    });
    const { container } = render(
      <ThemeProvider theme={theme}>
        <AuthContext.Provider value={{ user: { id: 1 } }}>
          <MemoryRouter initialEntries={["/chats/uuid-b"]}>
            <Route path="/chats/:id">
              <ChatList
                chats={chats}
                handleSelectChat={() => {}}
                handleDeleteChat={() => {}}
                handleEditChat={() => {}}
                pageInfo={{ hasMore: false }}
                loading={false}
              />
            </Route>
          </MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );

    const items = Array.from(container.querySelectorAll(".MuiListItem-root"));
    expect(items).toHaveLength(2);
    const active = items.filter((el) => /listItemActive/.test(el.className));
    expect(active).toHaveLength(1);
    expect(active[0].textContent).toContain("Suporte");
  });
});
