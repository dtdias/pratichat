// Cria um administrador adicional numa instalação existente.
// Executado pelo setup.js com `docker compose exec -T -e CREATE_ADMIN_PASSWORD backend node dist/scripts/setupAdmin.js`.
// A senha vem do ambiente (nunca em argumento de linha de comando) e não é impressa.
//
// Códigos de saída: 0 criado; 1 dado inválido ou erro; 2 e-mail já existe (nada alterado);
// 3 empresa inexistente; 4 limite de usuários do plano atingido.

import sequelize from "../database";
import User from "../models/User";
import Company from "../models/Company";
import Plan from "../models/Plan";

const EXIT = { ok: 0, invalid: 1, exists: 2, company: 3, limit: 4 };

async function main(): Promise<number> {
  // Modo renomear (setup --rename-company): troca só o nome de UMA empresa, pelo id. Nada mais muda.
  if (process.env.CREATE_ADMIN_RENAME === "1") {
    const id = Number(process.env.RENAME_COMPANY_ID || 0);
    const newName = (process.env.RENAME_COMPANY_NAME || "").trim();
    if (!Number.isInteger(id) || id < 1) { console.error("id de empresa inválido"); return EXIT.invalid; }
    if (newName.length < 2 || newName.length > 100) { console.error("nome inválido (2 a 100 caracteres)"); return EXIT.invalid; }
    const company = await Company.findByPk(id);
    if (!company) { console.error(`empresa ${id} não encontrada`); return EXIT.company; }
    const oldName = company.name;
    await company.update({ name: newName });
    console.log(`EMPRESA_RENOMEADA id=${id} de="${oldName}" para="${newName}"`);
    return EXIT.ok;
  }

  // Modo contagem (setup decide se o banco está vazio): imprime CONTAGEM=<usuarios+empresas>.
  if (process.env.CREATE_ADMIN_COUNT === "1") {
    const users = await User.count();
    const companies = await Company.count();
    console.log(`CONTAGEM=${users + companies}`);
    return EXIT.ok;
  }

  // Modo listagem (usado pelo setup para mostrar as empresas): uma linha "id|nome" por empresa.
  if (process.env.CREATE_ADMIN_LIST === "1") {
    const companies = await Company.findAll({ attributes: ["id", "name"], order: [["id", "ASC"]] });
    companies.forEach(c => console.log(`${c.id}|${c.name}`));
    return EXIT.ok;
  }

  const name = (process.env.CREATE_ADMIN_NAME || "Admin").trim();
  const email = (process.env.CREATE_ADMIN_EMAIL || "").trim();
  const password = process.env.CREATE_ADMIN_PASSWORD || "";
  const companyId = Number(process.env.CREATE_ADMIN_COMPANY_ID || 1);
  const isSuper = process.env.CREATE_ADMIN_SUPER === "true";

  if (name.length < 2) { console.error("nome inválido (mínimo 2 caracteres)"); return EXIT.invalid; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error("e-mail inválido"); return EXIT.invalid; }
  if (password.length < 8 || password === "123456") { console.error("senha inválida (mínimo 8 caracteres, não pode ser 123456)"); return EXIT.invalid; }
  if (!Number.isInteger(companyId) || companyId < 1) { console.error("empresa inválida"); return EXIT.invalid; }

  const existing = await User.findOne({ where: { email } });
  if (existing) { console.error(`e-mail já existe: ${email}. Nada foi alterado.`); return EXIT.exists; }

  const company = await Company.findOne({ where: { id: companyId }, include: [{ model: Plan, as: "plan" }] });
  if (!company) { console.error(`empresa ${companyId} não encontrada`); return EXIT.company; }

  const usersCount = await User.count({ where: { companyId } });
  if (company.plan && usersCount >= company.plan.users) {
    console.error(`limite de usuários do plano atingido na empresa ${companyId} (${usersCount}/${company.plan.users})`);
    return EXIT.limit;
  }

  // Mesmos campos que o CreateUserService (criação pela interface): allTicket com o padrão da interface e da
  // migration ("desabled", grafia do código, não corrigir aqui), whatsappId nulo, sem fila, super só quando verdadeiro.
  const user = await User.create(
    {
      name,
      email,
      password,
      companyId,
      profile: "admin",
      whatsappId: null,
      allTicket: "desabled",
      ...(isSuper ? { super: true } : {}),
    },
    { include: ["queues", "company"] }
  );
  await user.$set("queues", []);
  await user.reload();
  console.log(`ADMIN_CRIADO email=${email} empresa=${companyId} super=${isSuper ? "sim" : "nao"}`);
  return EXIT.ok;
}

// Sem process.exit aqui: ele cortaria o stdout antes do flush (a listagem sairia vazia em pipe).
main()
  .then(async code => {
    await sequelize.close();
    process.exitCode = code;
  })
  .catch(async err => {
    console.error(`erro ao criar administrador: ${err && err.message ? err.message : err}`);
    await sequelize.close().catch(() => undefined);
    process.exitCode = 1;
  });
