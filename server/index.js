require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { sequelize, User, Category, Product, Order } = require("./models");
const { Op } = require("sequelize");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.post("/api/auth/login", async (req, res) => {
  try {
    const { login } = req.body;

    if (!login) {
      return res.status(400).json({ message: "Логин обязателен" });
    }

    const user = await User.findOne({ where: { login } });

    if (!user) {
      return res.status(404).json({ message: "Пользователь не найден" });
    }

    return res.json({
      id: user.id,
      login: user.login,
      fullName: user.fullName,
      role: user.role,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

app.get("/api/categories", async (req, res) => {
  try {
    const categories = await Category.findAll({ order: [["id", "ASC"]] });
    return res.json(categories);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

function hasOrdersLastMonth(orders) {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

  return orders.some((order) => {
    if (order.status === "cancelled") return false;
    const d = new Date(order.createdAt);
    return d >= from && d <= to;
  });
}

app.get("/api/products", async (req, res) => {
  try {
    const { search, categoryId, sort } = req.query;
    const where = {};

    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { description: { [Op.iLike]: `%${search}%` } },
      ];
    }

    if (categoryId) {
      where.categoryId = Number(categoryId);
    }

    let order = [["id", "ASC"]];
    if (sort === "price_asc") order = [["price", "ASC"]];
    if (sort === "price_desc") order = [["price", "DESC"]];

    const products = await Product.findAll({
      where,
      include: [{ model: Category, as: "category" }],
      order,
    });

    const result = [];

    for (const product of products) {
      const orders = await Order.findAll({
        where: { productId: product.id },
      });

      const discountPercent = hasOrdersLastMonth(orders) ? 0 : 25;
      const price = Number(product.price);
      const finalPrice = Math.round(price * (1 - discountPercent / 100));

      result.push({
        ...product.toJSON(),
        discountPercent,
        finalPrice,
      });
    }

    return res.json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

app.get("/api/products/:id", async (req, res) => {
  try {
    const product = await Product.findByPk(req.params.id, {
      include: [{ model: Category, as: "category" }],
    });

    if (!product) {
      return res.status(404).json({ message: "Товар не найден" });
    }

    const orders = await Order.findAll({
      where: { productId: product.id },
    });

    const discountPercent = hasOrdersLastMonth(orders) ? 0 : 25;
    const price = Number(product.price);
    const finalPrice = Math.round(price * (1 - discountPercent / 100));

    return res.json({
      ...product.toJSON(),
      discountPercent,
      finalPrice,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

async function getUserFromHeader(req) {
  const userId = req.headers["x-user-id"];
  if (!userId) return null;
  return User.findByPk(Number(userId));
}

app.get("/api/orders", async (req, res) => {
  try {
    const user = await getUserFromHeader(req);
    if (!user) {
      return res.status(401).json({ message: "Нет авторизации" });
    }

    const where = {};
    if (user.role === "client") {
      where.userId = user.id;
    }

    const orders = await Order.findAll({
      where,
      include: [
        { model: Product, as: "product" },
        { model: User, as: "user" },
      ],
      order: [["id", "ASC"]],
    });

    return res.json(orders);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

app.post("/api/orders", async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const user = await getUserFromHeader(req);
    if (!user) {
      await t.rollback();
      return res.status(401).json({ message: "Нет авторизации" });
    }

    const { productId, quantity } = req.body;
    const qty = Number(quantity);

    if (!productId || !qty || qty < 1) {
      await t.rollback();
      return res.status(400).json({ message: "Некорректные данные" });
    }

    const product = await Product.findByPk(productId, { transaction: t });
    if (!product) {
      await t.rollback();
      return res.status(404).json({ message: "Товар не найден" });
    }

    if (product.stock < qty) {
      await t.rollback();
      return res.status(400).json({ message: "Недостаточно товара на складе" });
    }

    const orders = await Order.findAll({
      where: { productId: product.id },
      transaction: t,
    });
    const discountPercent = hasOrdersLastMonth(orders) ? 0 : 25;
    const price = Number(product.price);
    const finalPrice = Math.round(price * (1 - discountPercent / 100));
    const totalPrice = finalPrice * qty;

    product.stock -= qty;
    await product.save({ transaction: t });

    const order = await Order.create(
      {
        userId: user.id,
        productId: product.id,
        quantity: qty,
        totalPrice,
        status: "new",
      },
      { transaction: t }
    );

    await t.commit();
    return res.status(201).json(order);
  } catch (err) {
    await t.rollback();
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

app.patch("/api/orders/:id", async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const user = await getUserFromHeader(req);
    if (!user) {
      await t.rollback();
      return res.status(401).json({ message: "Нет авторизации" });
    }

    const order = await Order.findByPk(req.params.id, { transaction: t });
    if (!order) {
      await t.rollback();
      return res.status(404).json({ message: "Заказ не найден" });
    }

    const { status } = req.body;
    if (!status) {
      await t.rollback();
      return res.status(400).json({ message: "Статус обязателен" });
    }

    if (status === "cancelled") {
      if (order.status === "cancelled") {
        await t.rollback();
        return res.status(400).json({ message: "Заказ уже отменён" });
      }

      const product = await Product.findByPk(order.productId, { transaction: t });
      if (product) {
        product.stock += order.quantity;
        await product.save({ transaction: t });
      }
    }

    order.status = status;
    await order.save({ transaction: t });
    await t.commit();
    return res.json(order);
  } catch (err) {
    await t.rollback();
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

app.delete("/api/orders/:id", async (req, res) => {
  try {
    const user = await getUserFromHeader(req);
    if (!user) {
      return res.status(401).json({ message: "Нет авторизации" });
    }

    if (user.role !== "admin") {
      return res.status(403).json({ message: "Только администратор" });
    }

    const order = await Order.findByPk(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Заказ не найден" });
    }

    await order.destroy();
    return res.json({ message: "Заказ удалён" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});

async function start() {
  try {
    await sequelize.authenticate();
    console.log("DB connected");
    app.listen(PORT, () => {
      console.log(`Server: http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Start error:", err);
    process.exit(1);
  }
}

start();
