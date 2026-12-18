import { cleanDocument, isNumericText, isValidCnpj, isValidCpf, isValidCpfCnpj } from "../cpf";

describe("cpf/cnpj da 2ª via", () => {
  it("tira os separadores que o cliente digita (pontos, traço, barra, espaço, vírgula)", () => {
    expect(cleanDocument("529.982.247-25")).toBe("52998224725");
    expect(cleanDocument("11.222.333/0001-81")).toBe("11222333000181");
    expect(cleanDocument(" 529 982, 247 25 ")).toBe("52998224725");
  });

  it("só dígitos são numéricos (sinal e letras não)", () => {
    expect(isNumericText("52998224725")).toBe(true);
    expect(isNumericText("5299a")).toBe(false);
    expect(isNumericText("")).toBe(false);
  });

  it("CPF: dígitos verificadores válidos aceitos; inválidos e sequências repetidas recusados", () => {
    expect(isValidCpf("52998224725")).toBe(true);
    expect(isValidCpf("52998224726")).toBe(false);
    expect(isValidCpf("11111111111")).toBe(false);
    expect(isValidCpf("1234")).toBe(false);
  });

  it("CNPJ: dígitos verificadores válidos aceitos; inválidos recusados", () => {
    expect(isValidCnpj("11222333000181")).toBe(true);
    expect(isValidCnpj("11222333000182")).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
  });

  it("CPF ou CNPJ válido", () => {
    expect(isValidCpfCnpj("52998224725")).toBe(true);
    expect(isValidCpfCnpj("11222333000181")).toBe(true);
    expect(isValidCpfCnpj("12345678901")).toBe(false);
  });
});
