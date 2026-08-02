import { describe, expect, it } from "vitest";
import { getDesignTokens } from "./tokens";

describe("Pratichat design tokens", () => {
  it("keeps primary action colors stable across themes", () => {
    expect(getDesignTokens("light").colors.primary).toBe("#024AD8");
    expect(getDesignTokens("dark").colors.primary).toBe("#024AD8");
  });

  it("provides distinct readable surfaces for dark mode", () => {
    const tokens = getDesignTokens("dark");

    expect(tokens.colors.canvas).not.toBe(tokens.colors.cloud);
    expect(tokens.colors.ink).toBe("#F8FAFC");
    expect(tokens.radius.button).toBe(4);
    expect(tokens.radius.card).toBe(16);
  });
});
