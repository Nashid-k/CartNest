const Order=require('../models/orderModel')
const { transitionItem } = require('../utils/orderAdjustments');


const renderOrders = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 4;
    const skip = (page - 1) * limit;

    const totalOrders = await Order.countDocuments();
    const totalPages = Math.ceil(totalOrders / limit);

    const orderData = await Order.find()
      .sort({createdAt:-1})
      .populate("orderedItem.productId")
      .populate('userId')
      .skip(skip)
      .limit(limit);

    res.render('order', {
      orderData,
      currentPage: page,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
      nextPage: page + 1,
      previousPage: page - 1,
    });
  } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
  }
};


  const updateOrderStatus = async (req, res) => {
    const { orderId, orderItemId, productStatus } = req.body;
    try {
      const order = await Order.findById(orderId);
      if (!order) {
        return res.status(404).json({ message: 'Order not found' });
      }
  
      const item = order.orderedItem.id(orderItemId);
      if (!item) {
        return res.status(404).json({ message: 'Order item not found' });
      }
      const allowedNext = { pending: 'shipped', shipped: 'delivered' };
      if (allowedNext[item.status] !== productStatus) {
        return res.status(409).json({ message: 'Invalid order status transition' });
      }
      if (order.paymentMethod === 'razorpay' && !order.paymentStatus) {
        return res.status(409).json({ message: 'Order must be paid before shipment' });
      }
      item.status = productStatus;
      if (productStatus === 'delivered') {
        item.deliveredAt = new Date();
        order.deliveryDate = new Date();
      }
      await order.save();
  
      res.status(200).json({ message: 'Product status updated successfully' });
    } catch (error) {
      console.error(error.message);
      res.status(500).json({ message: 'Internal server error' });
    }
  };
  

  



  const orderDetails = async (req, res) => {
    try {
        const { productId, userId, orderId } = req.query;

        const order = await Order.findOne({ _id: orderId, userId: userId })
            .populate('orderedItem.productId')
            .populate('userId')
            .populate('deliveryAddress')
            .populate('deliveryCharge')

        if (!order) {
            return res.status(404).send("Order not found");
        }

        const product = order.orderedItem.find(item => item.productId._id.toString() === productId);
        if (!product) {
            return res.status(404).send("Product not found in this order");
        }

        res.render('orderDetails', { order, product });
    } catch (error) {
    return res.status(500).send({ error: "Internal server error" });
        res.status(500).send("Internal Server Error");
    }
};


const renderReturnRequest = async(req,res)=>{
    try{
     
    const returnRequests= await Order.find({ 'orderedItem.status': 'returnrequested' })
  .populate('userId') 
  .populate('orderedItem.productId'); 
  
  
  res.render('return', { returnRequests});
    }catch(error){
      console.log(error.message);
    }
  }
  
  
  
  const acceptReturn = async (req, res) => {
    try {
      const result = await transitionItem({ orderId: req.body.orderId, orderItemId: req.body.orderItemId, action: 'accept-return' });
      return res.status(200).json({ success: 'Return accepted successfully', refundAmount: result.refundAmount });
    } catch (error) {
      console.error('Error accepting return:', error.message);
      return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Internal server error' });
    }
  };
  





module.exports={
    renderReturnRequest,
    acceptReturn,
    orderDetails,
    renderOrders,
    updateOrderStatus,
}
