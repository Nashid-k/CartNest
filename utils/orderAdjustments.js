const mongoose = require('mongoose');
const Order = require('../models/orderModel');
const Products = require('../models/productModel');
const Wallet = require('../models/walletModel');

async function transitionItem({ orderId, orderItemId, userId, action, reason }) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const orderQuery = { _id: orderId };
      if (userId) orderQuery.userId = userId;
      const order = await Order.findOne(orderQuery).session(session);
      if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });
      const item = order.orderedItem.id(orderItemId);
      if (!item) throw Object.assign(new Error('Order item not found'), { statusCode: 404 });
      if (reason !== undefined && (typeof reason !== 'string' || reason.length > 1000)) {
        throw Object.assign(new Error('Reason must be 1000 characters or fewer'), { statusCode: 400 });
      }

      if (action === 'cancel') {
        if (order.paymentMethod === 'razorpay' && !order.paymentStatus) {
          throw Object.assign(new Error('A pending Razorpay payment cannot be cancelled here'), { statusCode: 409 });
        }
        if (item.status !== 'pending') throw Object.assign(new Error('Only pending items can be cancelled'), { statusCode: 409 });
        item.status = 'Cancelled';
        item.reason = reason;
      } else if (action === 'request-return') {
        if (typeof reason !== 'string' || !reason.trim() || reason.length > 1000) {
          throw Object.assign(new Error('A return reason is required'), { statusCode: 400 });
        }
        if (!order.paymentStatus || item.status !== 'delivered') {
          throw Object.assign(new Error('Only paid, delivered items can be returned'), { statusCode: 409 });
        }
        const configuredWindow = Number(process.env.RETURN_WINDOW_DAYS || 7);
        const windowDays = Number.isInteger(configuredWindow) && configuredWindow > 0 ? configuredWindow : 7;
        const deliveredAt = item.deliveredAt || order.deliveryDate || order.updatedAt;
        if (!deliveredAt || Date.now() - new Date(deliveredAt).getTime() > windowDays * 24 * 60 * 60 * 1000) {
          throw Object.assign(new Error(`Return window is ${windowDays} days from delivery`), { statusCode: 409 });
        }
        item.status = 'returnrequested';
        item.reason = reason;
      } else if (action === 'accept-return') {
        if (!order.paymentStatus || item.status !== 'returnrequested') {
          throw Object.assign(new Error('Return request is no longer eligible'), { statusCode: 409 });
        }
        item.status = 'Returned';
      } else {
        throw Object.assign(new Error('Unsupported order action'), { statusCode: 400 });
      }

      let refundAmount = 0;
      if (action === 'cancel' || action === 'accept-return') {
        const paid = order.paymentStatus && order.paymentMethod !== 'cashOnDelivery';
        refundAmount = paid ? Math.max(0, item.totalProductAmount || 0) : 0;
        const terminal = order.orderedItem.every(row => ['Cancelled', 'Returned'].includes(row.status));
        if (paid && terminal && order.deliveryCharge > 0 && !order.deliveryRefunded) {
          refundAmount += order.deliveryCharge;
          order.deliveryRefunded = true;
        }

        if (refundAmount > 0) {
          const wallet = await Wallet.findOne({ userId: order.userId }).session(session);
          if (!wallet) throw Object.assign(new Error('Wallet not found for refund'), { statusCode: 409 });
          wallet.balance += refundAmount;
          wallet.transactions.push({ amount: refundAmount, transactionMethod: 'Refund', date: new Date() });
          await wallet.save({ session });
        }

        const stockReserved = order.paymentMethod !== 'razorpay' || order.paymentStatus;
        if (stockReserved) {
          const restock = await Products.updateOne(
            { _id: item.productId },
            { $inc: { quantity: item.quantity } },
            { session }
          );
          if (!restock.modifiedCount) throw Object.assign(new Error('Product inventory could not be restored'), { statusCode: 409 });
        }
      }

      await order.save({ session });
      result = { orderId: order._id, refundAmount };
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = { transitionItem };
