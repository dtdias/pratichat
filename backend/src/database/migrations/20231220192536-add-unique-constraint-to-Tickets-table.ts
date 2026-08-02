import { QueryInterface } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const [constraints] = await queryInterface.sequelize.query(
      "SELECT 1 FROM pg_constraint WHERE conname = 'contactid_companyid_unique'"
    );

    if (constraints.length > 0) {
      await queryInterface.removeConstraint("Tickets", "contactid_companyid_unique");
    }

    return queryInterface.addConstraint("Tickets", ["contactId", "companyId", "whatsappId"], {
      type: "unique",
      name: "contactid_companyid_unique"
    });
  },

  down: (queryInterface: QueryInterface) => {
    return queryInterface.removeConstraint(
      "Tickets",
      "contactid_companyid_unique"
    );
  }
};
