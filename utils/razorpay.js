const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const Order = require('../models/orderModel');
const CartItem = require('../models/cartModel');
const Products = require('../models/productModel');
const User = require('../models/userModel');
const Coupon = require('../models/couponModel');

const keyId = process.env.razorpay_id || process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.razorpay_secret || process.env.RAZORPAY_KEY_SECRET;
const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });

async function createOrderForUser(orderId, userId) {
  const order = await Order.findOne({
    _id: orderId,
    userId,
    paymentMethod: 'razorpay',
    paymentStatus: false,
    paymentExpired: false
  });
  if (!order) return { error: 'Order not found or no longer payable', status: 404 };
  if (!Number.isFinite(order.orderAmount) || order.orderAmount <= 0) {
    return { error: 'Invalid order amount', status: 400 };
  }

  if (order.razorpayOrderId) {
    const existing = await razorpay.orders.fetch(order.razorpayOrderId);
    if (existing.amount !== Math.round(order.orderAmount * 100) || existing.currency !== 'INR') {
      return { error: 'Stored payment order does not match the order total', status: 409 };
    }
    return { orderId: order._id, razorpayOrderId: existing.id, amount: existing.amount, currency: existing.currency, keyId };
  }

  const providerOrder = await razorpay.orders.create({
    amount: Math.round(order.orderAmount * 100),
    currency: 'INR',
    receipt: `order_${order._id}`
  });
  const saved = await Order.findOneAndUpdate(
    { _id: order._id, userId, paymentStatus: false, paymentExpired: false },
    { $set: { razorpayOrderId: providerOrder.id } },
    { new: true }
  );
  if (!saved) return { error: 'Order is no longer payable', status: 409 };
  return {
    orderId: saved._id,
    razorpayOrderId: providerOrder.id,
    amount: providerOrder.amount,
    currency: providerOrder.currency,
    keyId
  };
}

async function verifyPaymentForUser(payload, userId) {
  const { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = payload;
  if (![orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature].every(value => typeof value === 'string' && value.length)) {
    return { error: 'Payment details are incomplete', status: 400 };
  }

  const expected = crypto.createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest();
  let received;
  try { received = Buffer.from(razorpay_signature, 'hex'); } catch { received = Buffer.alloc(0); }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    return { error: 'Payment verification failed', status: 400 };
  }

  const order = await Order.findOne({ _id: orderId, userId, paymentMethod: 'razorpay', razorpayOrderId: razorpay_order_id });
  if (!order) return { error: 'Order not found', status: 404 };
  if (order.paymentStatus) {
    if (order.razorpayPaymentId === razorpay_payment_id) return { orderId: order._id, alreadyProcessed: true };
    return { error: 'A different payment has already completed this order', status: 409 };
  }
  if (order.paymentExpired) return { error: 'This order is closed for payment', status: 409 };

  const payment = await razorpay.payments.fetch(razorpay_payment_id);
  if (payment.order_id !== order.razorpayOrderId ||
      payment.amount !== Math.round(order.orderAmount * 100) ||
      payment.currency !== 'INR' || payment.status !== 'captured') {
    return { error: 'Payment does not match this order', status: 400 };
  }

  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const payableOrder = await Order.findOne({
        _id: order._id, userId, paymentMethod: 'razorpay', paymentStatus: false,
        paymentExpired: false, razorpayOrderId: razorpay_order_id
      }).session(session);
      if (!payableOrder) throw Object.assign(new Error('Payment was already processed'), { statusCode: 409 });

      if (payableOrder.couponId) {
        const coupon = await Coupon.findOne({ _id: payableOrder.couponId, validity: { $gt: new Date() } }).session(session);
        if (!coupon) throw Object.assign(new Error('Coupon expired before payment'), { statusCode: 409, couponUnavailable: true });
        const claim = await User.updateOne(
          { _id: userId, usedCoupons: { $ne: payableOrder.couponId.toString() } },
          { $addToSet: { usedCoupons: payableOrder.couponId.toString() } },
          { session }
        );
        if (!claim.modifiedCount) throw Object.assign(new Error('Coupon was used by another completed order'), { statusCode: 409, couponUnavailable: true });
      }

      for (const item of payableOrder.orderedItem) {
        const stock = await Products.updateOne(
          { _id: item.productId, is_listed: true, quantity: { $gte: item.quantity } },
          { $inc: { quantity: -item.quantity } },
          { session }
        );
        if (!stock.modifiedCount) throw Object.assign(new Error('Inventory is no longer available'), { statusCode: 409, inventoryUnavailable: true });
      }

      payableOrder.paymentStatus = true;
      payableOrder.razorpayPaymentId = razorpay_payment_id;
      await payableOrder.save({ session });
      await CartItem.deleteMany({ userId, _id: { $in: payableOrder.cartId } }, { session });
      updated = payableOrder;
    });
  } catch (error) {
    if (error.statusCode === 409) {
      const latest = await Order.findOne({ _id: order._id, userId });
      if (latest?.paymentStatus && latest.razorpayPaymentId === razorpay_payment_id) {
        return { orderId: latest._id, alreadyProcessed: true };
      }
    }
    if (error.inventoryUnavailable || error.couponUnavailable) {
      try {
        await razorpay.payments.refund(razorpay_payment_id, { amount: payment.amount });
        const issue = error.inventoryUnavailable ? 'Inventory unavailable; provider refund initiated' : 'Coupon unavailable; provider refund initiated';
        await Order.updateOne({ _id: order._id, paymentStatus: false }, { $set: { paymentExpired: true, razorpayPaymentId: razorpay_payment_id, paymentIssue: issue } });
        return { error: `${error.message}; refund initiated`, status: 409 };
      } catch (refundError) {
        console.error('Unable to refund payment after order validation conflict:', refundError.message);
        const issue = `${error.message}; refund requires manual review`;
        await Order.updateOne({ _id: order._id, paymentStatus: false }, { $set: { paymentExpired: true, paymentRefundPending: true, razorpayPaymentId: razorpay_payment_id, paymentIssue: issue } }).catch(() => {});
        return { error: 'Order validation failed and refund needs manual review', status: 502 };
      }
    }
    if (error.statusCode) return { error: error.message, status: error.statusCode };
    throw error;
  } finally {
    await session.endSession();
  }
  try {
    const earned = await Coupon.find({ minPurchaseAmount: { $lte: updated.orderAmount }, validity: { $gt: new Date() } });
    const user = await User.findById(userId).select('availableCoupons');
    const fresh = earned.filter(item => !user.availableCoupons.some(available => available.couponCode === item.code));
    if (fresh.length) await User.updateOne({ _id: userId }, { $addToSet: { availableCoupons: { $each: fresh.map(item => ({ couponId: item._id, couponCode: item.code })) } } });
  } catch (error) {
    console.error('Payment completed but earned coupon update failed:', error.message);
  }
  return { orderId: updated._id };
}

module.exports = { createOrderForUser, verifyPaymentForUser };
