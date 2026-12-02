const Products = require("../models/productModel");
const mongoose = require('mongoose');

const CartItem = require("../models/cartModel");
const User = require("../models/userModel");
const Address = require("../models/userAddress");
const Order = require("../models/orderModel");
const Wallet = require("../models/walletModel");
const ProductOffer = require('../models/productOffer')
const CategoryOffer = require('../models/categoryOffer')
const Coupon = require("../models/couponModel");
const { createOrderForUser, verifyPaymentForUser } = require('../utils/razorpay');

const addToCart = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { productId } = req.body;


    const product = await Products.findById(productId);
    if (!product) {
      return res.status(404).send("Product not found");
    }

    const price = product.price;
    const discount = product.discount || 0;

 
    const discountedPrice = Math.round(price - price * (discount / 100));


    let cartItem = await CartItem.findOne({
      userId: userId,
      "product.productId": productId,
    });

    if (!cartItem) {

      cartItem = new CartItem({
        userId: userId,
        product: [
          {
            productId: productId,
            quantity: 1,
            offerDiscount: discount,
            totalPrice: discountedPrice,
            price: discountedPrice,
          },
        ],
      });
    } else {
      const existingProductIndex = cartItem.product.findIndex(
        (item) => item.productId.toString() === productId
      );
      if (existingProductIndex !== -1) {
        return res.redirect("/cart");
      } else {
        cartItem.product.push({
          productId: productId,
          quantity: 1,
          offerDiscount: discount,
          totalPrice: discountedPrice,
          price: price,
        });
      }
    }


    await cartItem.save();

    res.redirect("/cart");
  } catch (error) {
    console.log(error.message);
    res.status(500).send("Internal Server Error");
  }
};

const renderCart = async (req, res) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.redirect("/login");
    }

    const userData = await User.findById(userId);
    const cartItems = await CartItem.find({ userId: userId }).populate(
      "product.productId"
    );


    const updatedCartItems = cartItems.map((item) => {
      item.product = item.product.map((prod) => {
        const unitPrice = prod.price / prod.quantity; 
        prod.totalPrice = Math.round(unitPrice * prod.quantity); 
        return prod;
      });
      return item;
    });

    req.session.cartItems = updatedCartItems;
    return res.render("cart", {
      cartItems: updatedCartItems,
      userData: userData,
    });
  } catch (error) {
    console.log(error.message);
    res.status(500).send("Internal Server Error");
  }
};

const updateCartItem = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { productId, quantityChange } = req.body;


    const cartItems = await CartItem.find({ userId }).populate(
      "product.productId"
    );

    if (!cartItems || cartItems.length === 0) {
      return res
        .status(404)
        .json({ message: "No cart items found for the user" });
    }


    const cartItemToUpdate = cartItems.find(
      (item) => item.product[0].productId.toString() === productId
    );

    if (!cartItemToUpdate) {
      return res.status(404).json({ message: "Cart item not found" });
    }

    const product = cartItemToUpdate.product[0];
    const newQuantity = product.quantity + parseInt(quantityChange);

    if (newQuantity < 1) {
      return res
        .status(400)
        .json({ message: "Quantity cannot be less than 1" });
    }


    const currentProduct = await Products.findById(product.productId);
    if (newQuantity > currentProduct.quantity) {
      return res.status(400).json({ message: "Not enough stock available" });
    }


    const unitPrice = product.totalPrice / product.quantity; 
    const newTotalPrice = Math.round(unitPrice * newQuantity);

 
    await CartItem.findOneAndUpdate(
      { _id: cartItemToUpdate._id, "product.productId": product.productId },
      {
        $set: {
          "product.$.quantity": newQuantity,
          "product.$.totalPrice": newTotalPrice,
        },
      },
      { new: true }
    );


    const updatedCartItems = await CartItem.find({ userId }).populate(
      "product.productId"
    );

    res.status(200).json({
      message: "Cart items updated successfully",
      cartItems: updatedCartItems,
    });
  } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
  }
};

const removeCartItem = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { productId } = req.body;
    const cartItem = await CartItem.findOne({
      userId,
      "product.productId": productId,
    }).populate("product.productId");
    if (!cartItem) return res.status(404).json({ success: false, message: "Cart item not found" });
    const product = cartItem.product[0];
    await CartItem.deleteOne({
      userId: userId,
      "product.productId": productId,
    });
    res.status(200).json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

const loadCheckout = async (req, res) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.redirect("/login");
    }

    const cartItems = await CartItem.find({ userId }).populate("product.productId");
    const userData = await User.findById(userId);
    const addressData = await Address.find({ userId });

    let subtotal = 0;
    let totalProductCount = 0;

    cartItems.forEach((cartItem) => {
      cartItem.product.forEach((product) => {
        subtotal += product.totalPrice ;
        totalProductCount += product.quantity;
      });
    });

    let deliveryCharge = 0;
    if (totalProductCount === 1) {
      if (subtotal < 10000) {
        deliveryCharge = 25;
      } else if (subtotal < 40000) {
        deliveryCharge = 50;
      } else if (subtotal < 60000) {
        deliveryCharge = 100;
      }
    }

    const total = subtotal + deliveryCharge;



    res.render("checkout", {
      cartItems,
      subtotal,
      total,
      userData,
      addressData,
      razorpay_id: process.env.razorpay_id || process.env.RAZORPAY_KEY_ID,
      deliveryCharge,
      totalProductCount,
    });
  } catch (error) {
    res.status(500).render("error", {
      message: "An error occurred while processing your checkout.",
    });
  }
};


const placeOrder = async (req, res) => {
  let claimedCouponId = null;
  let pendingOrderId = null;
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Please login to place an order.",
      });
    }

    const { selectedAddress, paymentMethod, couponCode } = req.body;

    if (!selectedAddress) {
      return res.status(400).json({
        success: false,
        message: "Please select a delivery address.",
      });
    } else if (!paymentMethod) {
      return res.status(400).json({
        success: false,
        message: "Please select a payment method.",
      });
    }

    if (!['cashOnDelivery', 'wallet', 'razorpay'].includes(paymentMethod)) {
      return res.status(400).json({ success: false, message: 'Unsupported payment method.' });
    }
    const address = await Address.findOne({ _id: selectedAddress, userId: userId.toString() }).select('_id');
    if (!address) return res.status(400).json({ success: false, message: 'Select one of your saved addresses.' });

    const cartItems = await CartItem.find({ userId }).populate("product.productId");
    const cartId = cartItems.map((item) => item._id);

    if (cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty.",
      });
    }

    const orderedItems = [];
    const now = new Date();
    const [currentOffers, currentCategoryOffers] = await Promise.all([
      ProductOffer.find({ startDate: { $lte: now }, endDate: { $gte: now } }),
      CategoryOffer.find({ startDate: { $lte: now }, endDate: { $gte: now } })
    ]);

    let orderSubtotal = 0;
    let itemCount = 0;

    for (const cartItem of cartItems) {
      for (const productItem of cartItem.product) {
        const product = await Products.findById(productItem.productId).populate('category');
        if (!product) {
          return res.status(404).json({
            success: false,
            message: `Product not found with ID: ${productItem.productId}`,
          });
        }
        if (!Number.isFinite(product.price) || product.price < 0) {
          return res.status(409).json({ success: false, message: 'Product price is invalid.' });
        }
        if (!Number.isInteger(productItem.quantity) || productItem.quantity < 1 || product.quantity < productItem.quantity || !product.is_listed) {
          return res.status(400).json({
            success: false,
            message: `Insufficient stock for product: ${product.name}`,
          });
        }

        let discountedPrice = product.price;
        let appliedDiscount = 0;

        const productOffer = currentOffers.find(
          offer => offer.productId.toString() === product._id.toString()
        );
        if (productOffer) {
          appliedDiscount = Math.max(appliedDiscount, Number(productOffer.discountValue) || 0);
        }

        const categoryOffer = currentCategoryOffers.find(
          offer => offer.categoryId.toString() === product.category._id.toString()
        );
        if (categoryOffer) {
          appliedDiscount = Math.max(appliedDiscount, Number(categoryOffer.discountValue) || 0);
        }

        appliedDiscount = Math.min(100, Math.max(0, appliedDiscount));
        if (appliedDiscount > 0) {
          discountedPrice = Math.max(0, Math.ceil(product.price - (product.price * appliedDiscount) / 100));
        }

        const itemTotal = discountedPrice * productItem.quantity;
        orderSubtotal += itemTotal;
        itemCount += productItem.quantity;

        orderedItems.push({
          productId: productItem.productId,
          quantity: productItem.quantity,
          priceAtPurchase: product.price,
          discountedPrice: discountedPrice,
          totalProductAmount: itemTotal,
          status: 'pending'
        });

      }
    }

    let deliveryCharge = 0;
    if (itemCount === 1) {
      if (orderSubtotal < 10000) deliveryCharge = 25;
      else if (orderSubtotal < 40000) deliveryCharge = 50;
      else if (orderSubtotal < 60000) deliveryCharge = 100;
    }

    let coupon = null;
    let discount = 0;
    if (typeof couponCode === 'string' && couponCode.trim()) {
      coupon = await Coupon.findOne({ code: couponCode.trim(), validity: { $gt: now } });
      if (!coupon || orderSubtotal < coupon.minPurchaseAmount) {
        return res.status(400).json({ success: false, message: 'Coupon is invalid, expired, or the order does not meet its minimum.' });
      }
      const user = await User.findById(userId).select('usedCoupons');
      if (!user || user.usedCoupons.some(id => id.toString() === coupon._id.toString())) {
        return res.status(400).json({ success: false, message: 'Coupon has already been used.' });
      }
      if (coupon.discountType === 'percentage' && coupon.discountValue > 0 && coupon.discountValue <= 100) {
        discount = Math.round(orderSubtotal * coupon.discountValue) / 100;
      } else if (coupon.discountType === 'fixed' && coupon.discountValue > 0) {
        discount = Math.min(coupon.discountValue, orderSubtotal);
      } else {
        return res.status(400).json({ success: false, message: 'Coupon configuration is invalid.' });
      }
      discount = Math.min(orderSubtotal, Math.max(0, discount));
    }

    const discountRatio = orderSubtotal ? discount / orderSubtotal : 0;
    let distributedDiscount = 0;
    for (const orderedItem of orderedItems) {
      const itemDiscount = Math.floor(orderedItem.totalProductAmount * discountRatio);
      orderedItem.discountedPrice -= Math.floor(itemDiscount / orderedItem.quantity);
      orderedItem.totalProductAmount -= itemDiscount;
      distributedDiscount += itemDiscount;
    }


    const orderAmount = Math.round((orderSubtotal - distributedDiscount + deliveryCharge) * 100) / 100;
    if (!Number.isFinite(orderAmount) || orderAmount < 0) {
      return res.status(400).json({ success: false, message: 'Invalid order total.' });
    }

    let orderData;
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        if (coupon && paymentMethod !== 'razorpay') {
          const claim = await User.updateOne(
            { _id: userId, usedCoupons: { $ne: coupon._id.toString() } },
            { $addToSet: { usedCoupons: coupon._id.toString() } },
            { session: dbSession }
          );
          if (!claim.modifiedCount) throw Object.assign(new Error('Coupon has already been used.'), { statusCode: 409 });
          claimedCouponId = coupon._id.toString();
        }

        if (paymentMethod !== 'razorpay') {
          for (const item of orderedItems) {
            const stock = await Products.updateOne(
              { _id: item.productId, is_listed: true, quantity: { $gte: item.quantity } },
              { $inc: { quantity: -item.quantity } },
              { session: dbSession }
            );
            if (!stock.modifiedCount) throw Object.assign(new Error('Some items are out of stock. Please refresh your cart.'), { statusCode: 409 });
          }
        }

        if (paymentMethod === 'wallet') {
          const wallet = await Wallet.findOneAndUpdate(
            { userId, balance: { $gte: orderAmount } },
            { $inc: { balance: -orderAmount }, $push: { transactions: { amount: -orderAmount, transactionMethod: 'Payment', date: new Date() } } },
            { new: true, session: dbSession }
          );
          if (!wallet) throw Object.assign(new Error('Wallet not found or balance is insufficient.'), { statusCode: 400 });
        }

        orderData = new Order({
          userId, cartId, orderedItem: orderedItems, orderAmount, orderDate: new Date(),
          deliveryAddress: selectedAddress, deliveryCharge, paymentMethod,
          coupon: coupon ? coupon.code : undefined,
          couponId: coupon ? coupon._id : undefined,
          discount,
          paymentStatus: paymentMethod !== 'razorpay'
        });
        await orderData.save({ session: dbSession });
        if (paymentMethod !== 'razorpay') await CartItem.deleteMany({ _id: { $in: cartId }, userId }, { session: dbSession });
      });
    } finally {
      await dbSession.endSession();
    }
    pendingOrderId = orderData._id;

    if (paymentMethod === 'razorpay') {
      const paymentOrder = await createOrderForUser(orderData._id.toString(), userId.toString());
      if (paymentOrder.error) {
        const providerError = new Error(paymentOrder.error);
        providerError.statusCode = paymentOrder.status;
        throw providerError;
      }
    }

    if (paymentMethod !== 'razorpay') {
      try {
        const eligibleCoupons = await Coupon.find({ minPurchaseAmount: { $lte: orderAmount }, validity: { $gt: new Date() } });
        if (eligibleCoupons.length) {
          const user = await User.findById(userId).select('availableCoupons');
          const newCoupons = eligibleCoupons.filter(item => !user.availableCoupons.some(available => available.couponCode === item.code));
          if (newCoupons.length) {
            await User.updateOne({ _id: userId }, { $addToSet: { availableCoupons: { $each: newCoupons.map(item => ({ couponId: item._id, couponCode: item.code })) } } });
          }
        }
      } catch (couponAwardError) {
        console.error('Order saved, coupon award failed:', couponAwardError.message);
      }
    }

    if (paymentMethod === "razorpay") {
      const savedOrder = await Order.findById(orderData._id).select('razorpayOrderId');
      return res.json({
        success: true,
        orderId: orderData._id,
        razorpayOrderId: savedOrder.razorpayOrderId,
        amount: Math.round(orderAmount * 100),
        currency: 'INR',
        key_id: process.env.razorpay_id || process.env.RAZORPAY_KEY_ID,
      });
    } else {
      res.json({
        success: true,
        message: "Order placed successfully",
      });
    }
  } catch (error) {
    console.error("Error in placeOrder:", error);
    if (pendingOrderId && req.body.paymentMethod === 'razorpay') {
      await Order.deleteOne({ _id: pendingOrderId, paymentStatus: false }).catch(() => {});
      if (claimedCouponId) await User.updateOne({ _id: req.session.userId }, { $pull: { usedCoupons: claimedCouponId } }).catch(() => {});
    }
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : "An error occurred while placing the order.",
    });
  }
};





const verifyRazorpayPayment = async (req, res) => {
  try {
    const result = await verifyPaymentForUser(req.body, req.session.userId);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    return res.json({ success: true, message: "Payment verified successfully.", orderId: result.orderId });
  } catch (error) {
    console.error("Error in verifyRazorpayPayment:", error.message);
    return res.status(502).json({
      success: false,
      message: "Unable to verify payment.",
    });
  }
};

const addNewAddress = async (req, res) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.redirect("/login");
    } else {
      const userData = await User.findById(userId);
      res.render("addCheckoutAddress", { userData });
    }
  } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
  }
};
const insertCheckoutAddress = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { pincode, locality, address, city, state, addresstype } = req.body;

    if (!userId) {
      req.flash("error", "You must be logged in to perform this action");
      return res.redirect("/login");
    }


    const trimmedPincode = pincode.trim();
    const trimmedLocality = locality.trim();
    const trimmedAddress = address.trim();
    const trimmedCity = city.trim();
    const trimmedState = state.trim();
    const trimmedAddresstype = addresstype.trim();

    if (!trimmedPincode || !trimmedLocality || !trimmedAddress || !trimmedCity || !trimmedState || !trimmedAddresstype) {
      req.flash("error", "All fields are required");
      return res.redirect("/addNewAddress");
    }
   

    let numRegex = /^\d+$/
    const pincodeRegex = /^\d{6}$/;  
    if (!pincodeRegex.test(trimmedPincode)) {
      req.flash("error", "Pincode must contain exactly 6 digits");
      return res.redirect("/addNewAddress");
    }

    const allFieldsAreSpaces = Object.values(req.body).every(
      (value) => value.trim() === ""
    );
    if (allFieldsAreSpaces) {
      req.flash("error", "All fields cannot be empty or contain only spaces");
      return res.redirect("/addNewAddress");
    }
    if(numRegex.test(trimmedLocality||trimmedAddress||trimmedCity||trimmedCity)){
      req.flash("error", "Enter a valid address");
      return res.redirect("/addNewAddress");
    }

    const newAddress = new Address({
      userId,
      pincode: trimmedPincode,
      locality: trimmedLocality,
      address: trimmedAddress,
      city: trimmedCity,
      state: trimmedState,
      addresstype: trimmedAddresstype,
    });

    const userAddress = await newAddress.save();

    req.session.useraddress = userAddress;
    req.flash("success", "Address added successfully");
    res.redirect("/checkout");
  } catch (error) {
    console.error(error); 
    req.flash("error", "Internal server error");
    res.redirect("/addNewAddress");
  }
};


const removeAddress = async (req, res) => {
  try {
    const addressId = req.params.id;
    const deleted = await Address.findOneAndDelete({ _id: addressId, userId: req.session.userId });
    if (!deleted) return res.status(404).json({ success: false, message: "Address not found" });
    res.json({ success: true, message: "Address removed successfully" });
  } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
  }
};

const applyCoupon = async (req, res) => {
  try {
    const { couponCode } = req.body;
    const userId = req.session.userId;
    const userData = await User.findById(userId);

    if (!userData) return res.status(401).json({ success: false, message: 'Please log in again.' });

    const coupon = await Coupon.findOne({ code: couponCode });

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Coupon not found",
      });
    }
    if (coupon.validity <= new Date()) {
      return res.status(400).json({ success: false, message: 'Coupon has expired.' });
    }

    const isCouponUsed = userData.usedCoupons.includes(coupon._id.toString());

    if (isCouponUsed) {
      return res.status(400).json({
        success: false,
        message: "Coupon has already been used",
      });
    }

    const cartItems = await CartItem.find({ userId }).populate(
      "product.productId"
    );

    let orderAmount = 0;
    cartItems.forEach((item) => {
      item.product.forEach((product) => {
        orderAmount += product.totalPrice;
      });
    });

    if (orderAmount <= coupon.minPurchaseAmount) {
      return res.status(400).json({
        success: false,
        message: `Order amount must be greater than ${coupon.minPurchaseAmount} to use this coupon`,
      });
    }

    let discount;
    if (coupon.discountType === "percentage") {
      if (coupon.discountValue <= 0 || coupon.discountValue > 100) return res.status(400).json({ success: false, message: 'Coupon configuration is invalid' });
      discount = Math.round(orderAmount * coupon.discountValue) / 100;
    } else if (coupon.discountType === "fixed") {
      if (coupon.discountValue <= 0) return res.status(400).json({ success: false, message: 'Coupon configuration is invalid' });
      discount = Math.min(coupon.discountValue, orderAmount);
    } else {
      return res.status(400).json({ success: false, message: 'Coupon configuration is invalid' });
    }

    const newTotal = orderAmount - discount;

    return res.status(200).json({
      success: true,
      newTotal: newTotal,
      discount: discount,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const removeCoupon = async (req, res) => {
  try {
    const userId = req.session.userId;
    const userData = await User.findById(userId);

    if (!userData) return res.status(401).json({ success: false, message: 'Please log in again.' });

    const { couponCode } = req.body;
    const coupon = await Coupon.findOne({ code: couponCode });

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Coupon not found",
      });
    }

    // Recalculate order total without coupon
    const cartItems = await CartItem.find({ userId }).populate(
      "product.productId"
    );

    let orderAmount = 0;
    cartItems.forEach((item) => {
      item.product.forEach((product) => {
        orderAmount += product.totalPrice;
      });
    });

    return res.status(200).json({
      success: true,
      newTotal: orderAmount,
      discount: 0,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};


const renderOrderPlaced = async (req, res) => {
  try {
    res.render("orderplaced");
  } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
  }
};

module.exports = {
  renderCart,
  addToCart,
  removeCartItem,
  loadCheckout,
  updateCartItem,
  placeOrder,
  verifyRazorpayPayment,
  addNewAddress,
  insertCheckoutAddress,
  removeAddress,
  applyCoupon,
  removeCoupon,
  renderOrderPlaced,
};
