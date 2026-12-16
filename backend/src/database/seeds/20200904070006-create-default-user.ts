import { QueryInterface } from "sequelize";
import { hash } from "bcryptjs";

module.exports = {
  up: (queryInterface: QueryInterface) => {
    return queryInterface.sequelize.transaction(async t => {
      // Valores do ambiente (o setup.js passa SEED_*); sem eles, o padrão antigo.
      // A senha nunca é gravada em arquivo: só o hash vai para o banco.
      const passwordHash = await hash(process.env.SEED_ADMIN_PASSWORD || "123456", 8);
      return Promise.all([
        queryInterface.bulkInsert(
          "Users",
          [
            {
              name: process.env.SEED_ADMIN_NAME || "Admin",
              email: process.env.SEED_ADMIN_EMAIL || "admin@admin.com",
              profile: "admin",
              passwordHash,
              companyId: 1,
              createdAt: new Date(),
              updatedAt: new Date(),
              super: true
            }
          ],
          { transaction: t }
        )
      ]);
    });
  },

  down: async (queryInterface: QueryInterface) => {
    return queryInterface.bulkDelete("Users", {});
  }
};
