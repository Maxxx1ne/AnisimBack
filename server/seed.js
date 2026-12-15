require("dotenv").config();
const { sequelize, Category, User, Product, Order } = require("./models");
const raw = require("./mockData.json");

const ACTIVE_VARIANT = "variantA";
const data = raw[ACTIVE_VARIANT];

async function seed() {
  try {
    await sequelize.authenticate();
    console.log("DB connected");

    await sequelize.sync({ force: true });
    console.log("Tables recreated");

    for (const cat of data.categories) {
      await Category.findOrCreate({
        where: { id: cat.id },
        defaults: { id: cat.id, name: cat.name },
      });
    }
    console.log("Categories OK");

    for (const u of data.users) {
      await User.findOrCreate({
        where: { id: u.id },
        defaults: {
          id: u.id,
          login: u.login,
          fullName: u.full_name,
          role: u.role_code,
        },
      });
    }
    console.log("Users OK");

    for (const p of data.products) {
      const stock = p.variants.reduce((sum, v) => sum + v.quantity, 0);

      await Product.findOrCreate({
        where: { id: p.id },
        defaults: {
          id: p.id,
          name: p.name,
          description: p.description,
          manufacturer: p.manufacturer_name,
          composition: p.composition,
          price: p.base_price,
          stock,
          image: p.image || null,
          categoryId: p.category_id,
        },
      });
    }
    console.log("Products OK");

    for (const o of data.orders) {
      for (const item of o.items) {
        await Order.create({
          userId: o.user_id,
          productId: item.product_id,
          quantity: item.quantity,
          totalPrice: item.unit_price * item.quantity,
          status: "completed",
          createdAt: new Date(o.order_date),
        });
      }
    }
    console.log("Orders OK");

    console.log("Seed finished");
    process.exit(0);
  } catch (err) {
    console.error("Seed error:", err);
    process.exit(1);
  }
}

seed();
