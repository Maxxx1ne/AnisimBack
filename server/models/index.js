const sequelize = require("../config/database");
const Category = require("./Category");
const User = require("./User");
const Product = require("./Product");
const Order = require("./Order");

Category.hasMany(Product, { foreignKey: "categoryId", as: "products" });
Product.belongsTo(Category, { foreignKey: "categoryId", as: "category" });

User.hasMany(Order, { foreignKey: "userId", as: "orders" });
Order.belongsTo(User, { foreignKey: "userId", as: "user" });

Product.hasMany(Order, { foreignKey: "productId", as: "orders" });
Order.belongsTo(Product, { foreignKey: "productId", as: "product" });

module.exports = {
  sequelize,
  Category,
  User,
  Product,
  Order,
};