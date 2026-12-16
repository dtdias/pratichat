import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AccessibleIconButton from ".";

describe("AccessibleIconButton", () => {
  it("exposes its label and tooltip to keyboard users", async () => {
    render(
      <AccessibleIconButton label="Excluir item">
        <span aria-hidden="true">x</span>
      </AccessibleIconButton>
    );

    const button = screen.getByRole("button", { name: "Excluir item" });
    expect(button).toBeInTheDocument();

    fireEvent.mouseOver(button);
    fireEvent.focus(button);

    await waitFor(() => {
      expect(screen.getByRole("tooltip")).toHaveTextContent("Excluir item");
    });
  });
});
