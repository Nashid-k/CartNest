const Products = require('../models/productModel')
const User = require("../models/userModel");
const Address = require("../models/userAddress");
const Order = require("../models/orderModel");
const Coupons =  require('../models/couponModel')
const PDFDocument = require('pdfkit');
const { createOrderForUser, verifyPaymentForUser } = require('../utils/razorpay');
const { transitionItem } = require('../utils/orderAdjustments');

const renderProfile = async (req, res) => {
    try {
        const userId = req.session.userId;

        if (!userId) {
            return res.redirect("/login");
        }

        const userData = await User.findById(userId);

        if (!userData) {
            console.log("User not found");
            return res.status(404).send("User not found");
        }

        res.render("profile", { userData });
    } catch (error) {
        console.log(error.message);
        res.status(500).json({ error: "Internal server error" });
    }
};

const renderEditProfile = async (req, res) => {
    try {
        const userId = req.session.userId;

        if (!userId) {
            return res.redirect("/login");
        }

        const userData = await User.findById(userId);

        if (!userData) {
            console.log("User not found");
            return res.status(404).send("User not found");
        }

        res.render("editprofile", { userData });
    } catch (error) {
        console.log(error.message);
        res.status(500).json({ error: "Internal server error" });
    }
};

const updateProfile = async (req, res) => {
    try {
      const userId = req.session.userId;
      let { name = '', mobile = '' } = req.body;

      name = name.trim();
  
      mobile = mobile.trim();
  
      
      if (name === "" || mobile === "") {
        req.flash('error', 'All fields are required');
        return res.redirect('/edit-profile');
      }
  

      const nameRegex = /^[a-zA-Z ]+$/;
      if (!nameRegex.test(name)) {
        req.flash('error', 'Please enter a valid name ');
        return res.redirect('/edit-profile');
      }
  
    
      const mobileRegex = /^[6-9]\d{9}$/;
      if (!mobileRegex.test(mobile)) {
        req.flash('error', 'Please enter a valid number');
        return res.redirect('/edit-profile');
      }
  

      const updatedProfile = await User.findByIdAndUpdate(userId, { name,mobile }, { new: true });
  
      if (updatedProfile) {
        res.redirect("/profile");
      } else {
        req.flash('error', 'Failed to update profile');
        res.redirect('/edit-profile');
      }
    } catch (error) {
      console.log(error.message);
      res.status(500).json({ error: "Internal server error" });
    }
  };
  
  
  
  

const renderaddress = async (req, res) => {
    try {
        const userId = req.session.userId;

        if (!userId) {
            return res.redirect("/login");
        }

        const user = await User.findById(userId);

        if (!user) {
            console.log("User not found");
            return res.status(404).send("User not found");
        }

        const addresses = await Address.find({ userId });

        res.render("address", { userData: user, addresses });
    } catch (error) {
        console.log(error.message);
        res.status(500).json({ error: "Internal server error" });
    }
};

const renderAddNewAddress = async (req, res) => {
    try {
        res.render("addnewaddress");
    } catch (error) {
        console.log(error.message);
        res.status(500).json({ error: "Internal server error" });
    }
};

const insertNewAddress = async (req, res) => {
    try {
      const userId = req.session.userId;
      const { pincode, locality, address, city, state, addresstype } = req.body;
      const trimmedPincode = pincode.trim();
      const trimmedLocality = locality.trim();
      const trimmedAddress = address.trim();
      const trimmedCity = city.trim();
      const trimmedState = state.trim();

  
      if (!userId) {
        req.flash("error", "You must be logged in to perform this action");
        return res.redirect("/login");
      }
      if (!trimmedPincode || !trimmedLocality || !trimmedAddress || !trimmedCity || !trimmedState) {
        req.flash("error", "All fields are required");
        return res.redirect("/add-address");
      }
     
  
      let numRegex = /^\d+$/
      const pincodeRegex = /^\d{6}$/;  
      if (!pincodeRegex.test(trimmedPincode)) {
        req.flash("error", "Enter a valid pincode");
        return res.redirect("/add-address");
      }
  
      const allFieldsAreSpaces = Object.values(req.body).every(
        (value) => value.trim() === ""
      );
      if (allFieldsAreSpaces) {
        req.flash("error", "All fields cannot be empty or contain only spaces");
        return res.redirect("/add-address");
      }
      if(numRegex.test(trimmedLocality||trimmedAddress||trimmedCity||trimmedCity)){
        req.flash("error", "Enter a valid address");
        return res.redirect("/add-address");
      }
    
      const newAddress = new Address({
        userId,
        pincode,
        locality,
        address,
        city,
        state,
        addresstype,
      });
  
      const userAddress = await newAddress.save();
  
      req.session.useraddress = userAddress;
      req.flash("success", "Address added successfully");
      res.redirect("/address");
    } catch (error) {
      console.log(error.message);
      req.flash("error", "Internal server error");
      res.redirect("/address");
    }
  };
  
  
  

const renderEditAddress = async (req, res) => {
    try {
        console.log("jhsdgfkhsgdfhasdghj");
        const userId = req.session.userId;
        console.log(`userId is ${userId}`);
        if (!userId) {
            return res.redirect("/login");
        }

        const addressId = req.query.id;
        console.log(addressId);
        const address = await Address.findById(addressId);
        console.log(address);

        if (!address || address.userId !== userId) {
            return res.status(404).send("Address not found");
        }

        res.render("editaddress", { userData: [address] });
    } catch (error) {
        console.error("Error rendering edit address:", error);
        res.status(500).json({ error: "Internal server error" });
    }
};
const updateAddress = async (req, res) => {
    try {
        const userId = req.session.userId;

        if (!userId) {
            req.flash("error", "You must be logged in to perform this action");
            return res.redirect("/login");
        }

        const addressId = req.body.addressId;
        const { pincode, locality, address, city, state, addresstype } = req.body;

        const pincodeRegex = /^\d+$/;
        if (!pincodeRegex.test(pincode)) {
            req.flash("error", "Pincode must contain only numbers");
            return res.redirect("/edit-address");
        }
        const existingAddress = await Address.findOne({ _id: addressId, userId });

        if (!existingAddress) {
            req.flash("error", "Address not found or does not belong to the user");
            return res.status(404).send("Address not found or does not belong to the user");
        }

        const updatedAddress = await Address.findByIdAndUpdate(
            addressId,
            { pincode, locality, address, city, state, addresstype },
            { new: true }
        );

        if (updatedAddress) {
            req.flash("success", "Address updated successfully");
            return res.redirect("/address");
        } else {
            req.flash("error", "Failed to update address");
            return res.status(500).send("Failed to update address");
        }
    } catch (error) {
        console.log(error.message);
        req.flash("error", "Internal server error");
        return res.redirect("/edit-address");
    }
};

const deleteAddress = async (req, res) => {
    try {
        const userId = req.session.userId;
        const addressId = req.params.id;

        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }

        const address = await Address.findOne({ _id: addressId, userId });

        if (!address) {
            console.log("Address not found or does not belong to the user");
            return res.status(404).json({ error: "Address not found or does not belong to the user" });
        }

        await Address.findByIdAndDelete(addressId);

        res.status(200).json({ message: "Address deleted successfully" });
    } catch (error) {
        console.log(error.message);
        res.status(500).json({ error: "Internal server error" });
    }
};


const renderMyOrder = async (req, res) => {
    try {
      if (req.session.userId) {
        const userId = req.session.userId;
        const user = await User.findById(userId);
        const orderData = await Order.find({ userId })
          .sort({createdAt:-1})
          .populate('orderedItem.productId')
          .populate('deliveryAddress');
        
        res.render('myorders', { orderData, userData: user });
      } else {
        res.redirect('/login');
      }
    } catch (error) {
      console.error(error.message);
      res.status(500).send('Internal Server Error');
    }
  };
  

  const renderOrderDetails = async (req, res) => {
    try {
        const userId = req.session.userId;
        const { productId, orderItemId } = req.query;

        const userData = await User.findById(userId);

        const orderData = await Order.findOne({
            userId: userId,
            'orderedItem.productId': productId,
            'orderedItem._id': orderItemId
        })
        .populate('orderedItem.productId')
        .populate('userId')
        .populate('deliveryAddress');

        if (!orderData) {
            return res.render("orderdetails", { message: "Order details not found." });
        }

        const specificProduct = orderData.orderedItem.find(item => item._id.toString() === orderItemId);

        res.render("orderdetails", { orderData, specificProduct, userData });
    } catch (error) {
        console.log(error.message);
        res.status(500).render("error", { message: "Internal Server Error" });
    }
};




const cancelOrder = async (req, res) => {
    try {
        const result = await transitionItem({
            orderId: req.body.orderId,
            orderItemId: req.body.orderItemId,
            userId: req.session.userId,
            action: 'cancel',
            reason: req.body.cancelReason
        });
        return res.status(200).json({ success: "Order item cancelled successfully", refundAmount: result.refundAmount });
    } catch (error) {
        console.error('Order cancellation failed:', error.message);
        return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
    }
};




const returnOrderRequest = async (req, res) => {
    try {
        await transitionItem({
            orderId: req.body.orderId,
            orderItemId: req.body.orderItemId,
            userId: req.session.userId,
            action: 'request-return',
            reason: req.body.returnReason
        });
        return res.status(200).json({ success: "Return request submitted successfully" });
    } catch (error) {
        console.error("Error returning order:", error.message);
        return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Internal server error" });
    }
};







const renderRefferal = async(req,res)=>{
    try{
        const userId = req.session.userId
        const userData = await User.findById(userId);
        res.render('refferal',{userData})
    }catch(error){
        console.log(error.message);
    }
}




const renderCoupon = async (req, res) => {
    try {
        const userId = req.session.userId;

        const userData = await User.findById(userId);

        if (!userData) {
            req.flash("error", "User not found.");
            return res.redirect("/login");
        }

        const userCoupons = userData.availableCoupons;

        if (!userCoupons || userCoupons.length === 0) {
            return res.render('coupons', { couponData: [], userData });
        }


        const allCoupons = await Coupons.find({ _id: { $in: userCoupons.map(coupon => coupon.couponId) } });
        

        const currentDate = new Date();
        const couponData = allCoupons.map(coupon => {
            const isExpired = new Date(coupon.validity) < currentDate;
            const isUsed = userData.usedCoupons.includes(coupon._id.toString());
            return {
                ...coupon.toObject(),
                isExpired,
                isUsed
            };
        });

        res.render('coupons', { couponData, userData });
    } catch (error) {
        console.log(error.message);
        req.flash("error", "Internal server error");
        res.redirect("/dashboard");
    }
}



const initiatePayment = async (req, res) => {
    try {
      const result = await createOrderForUser(req.body.orderId, req.session.userId);
      if (result.error) return res.status(result.status).json({ success: false, message: result.error });
      return res.json({ success: true, razorpayKey: result.keyId, amount: result.amount, orderId: result.razorpayOrderId });
    } catch (error) {
      console.error('Razorpay order creation failed:', error.message);
      return res.status(502).json({ success: false, message: 'Unable to initiate payment' });
    }
  };
  
const verifyPayment = async (req, res) => {
    try {
        const result = await verifyPaymentForUser(req.body, req.session.userId);
        if (result.error) return res.status(result.status).json({ success: false, message: result.error });
        return res.json({ success: true, message: "Payment verified", orderId: result.orderId });
    } catch (error) {
      console.error('Razorpay verification failed:', error.message);
      return res.status(502).json({ success: false, message: "Unable to verify payment" });
    }
  };


  
  const generateInvoice = async (req, res) => {
    try {
        const { orderId, productId } = req.params;

        const order = await Order.findOne({ _id: orderId, userId: req.session.userId })
            .populate('orderedItem.productId')
            .populate('deliveryAddress');

        if (!order) {
            return res.status(404).send('Order not found');
        }

        const specificProduct = order.orderedItem.find(item => item.productId._id.toString() === productId);

        if (!specificProduct) {
            return res.status(404).send('Product not found in the order');
        }

        const doc = new PDFDocument({ margin: 50 });
        let filename = `Invoice-${order._id}-${productId}.pdf`;
        filename = encodeURIComponent(filename);

        res.setHeader('Content-disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-type', 'application/pdf');

        const generateHr = (y) => {
            doc.strokeColor("#aaaaaa")
                .lineWidth(1)
                .moveTo(50, y)
                .lineTo(550, y)
                .stroke();
        };

        const formatCurrency = (amount) => {
            return "Rs. " + (amount / 100).toFixed(2);
        };

        const formatDate = (date) => {
            return new Date(date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
        };

        let pageNumber = 1;
        doc.on('pageAdded', () => {
            pageNumber++;
            doc.text(`Page ${pageNumber}`, 50, 750, { align: 'center' });
        });

        doc.fillColor("#444444")
            .fontSize(28)
            .text("Nashifa", 50, 50, { align: 'center' })
            .fontSize(14)
            .text("Invoice", 50, 80, { align: 'center' })
            .moveDown();

        doc.fontSize(20)
            .text("Invoice", 50, 160);

        generateHr(185);

        const customerInformationTop = 200;
        doc.fontSize(10)
            .text("Invoice Number:", 50, customerInformationTop)
            .font("Helvetica-Bold")
            .text(order._id, 150, customerInformationTop)
            .font("Helvetica")
            .text("Invoice Date:", 50, customerInformationTop + 15)
            .text(formatDate(order.createdAt), 150, customerInformationTop + 15)
            .font("Helvetica-Bold")
            .text("Shipping Address:", 300, customerInformationTop)
            .font("Helvetica")
            .text(order.deliveryAddress.address, 300, customerInformationTop + 15)
            .text(`${order.deliveryAddress.locality}, ${order.deliveryAddress.city}`, 300, customerInformationTop + 30)
            .text(`${order.deliveryAddress.state} - ${order.deliveryAddress.pincode}`, 300, customerInformationTop + 45);

        generateHr(customerInformationTop + 70);

        const invoiceTableTop = 330;

        doc.font("Helvetica-Bold");
        generateTableRow(
            doc,
            invoiceTableTop,
            "Item",
            "Quantity",
            "Unit Price",
            "Total"
        );
        generateHr(invoiceTableTop + 20);
        doc.font("Helvetica");

        const position = invoiceTableTop + 30;
        generateTableRow(
            doc,
            position,
            specificProduct.productId.name,
            specificProduct.quantity,
            formatCurrency(specificProduct.priceAtPurchase * 100),
            formatCurrency(specificProduct.priceAtPurchase *specificProduct.quantity* 100)
        );

        generateHr(position + 20);

        const subtotalPosition = position + 30;
        generateTableRow(
            doc,
            subtotalPosition,
            "",
            "",
            "Subtotal",
            formatCurrency(specificProduct.priceAtPurchase *specificProduct.quantity* 100)
        );

        const discountPosition = subtotalPosition + 20;
        const discount = (specificProduct.priceAtPurchase - specificProduct.discountedPrice)*specificProduct.quantity * 100;
        generateTableRow(
            doc,
            discountPosition,
            "",
            "",
            "Discount",
            formatCurrency(discount)
        );

        const totalPosition = discountPosition + 25;
        doc.font("Helvetica-Bold");
        generateTableRow(
            doc,
            totalPosition,
            "",
            "",
            "Total",
            formatCurrency(specificProduct.discountedPrice *specificProduct.quantity * 100)
        );
        doc.font("Helvetica");

        doc.fontSize(10)
            .text(
                "Thank you for your business. For any queries, please contact support@yourcompany.com",
                50,
                700,
                { align: "center", width: 500 }
            );

        doc.pipe(res);
        doc.end();

    } catch (error) {
        console.error('Error generating invoice:', error);
        res.status(500).send('Internal Server Error');
    }
};

function generateTableRow(doc, y, item, quantity, unitCost, total) {
    doc.fontSize(10)
        .text(item, 50, y)
        .text(quantity, 280, y, { width: 90, align: "right" })
        .text(unitCost, 370, y, { width: 90, align: "right" })
        .text(total, 0, y, { align: "right" });
}




const addReview = async(req,res)=>{
    try{
        const { productId, reviewText, starRating } = req.body;

       
        const product = await Products.findById(productId);
    
        if (!product) {
          return res.status(404).send('Product not found');
        }
    
      
        const rating = Number(starRating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof reviewText !== 'string' || !reviewText.trim() || reviewText.length > 2000) {
          return res.status(400).send('Invalid review');
        }
        const verifiedPurchase = await Order.exists({
          userId: req.session.userId,
          paymentStatus: true,
          orderedItem: { $elemMatch: { productId, status: 'delivered' } }
        });
        if (!verifiedPurchase) return res.status(403).send('A delivered purchase is required to review this product');
        const newReview = {
          userId: req.session.userId,
          reviewText: reviewText.trim(),
          starRating: rating
        };
    
      
        product.reviews.push(newReview);
        await product.save();
    
        res.status(200).send('Review submitted successfully!');
  
    }catch(error){
        console.error('Review submission failed:', error.message)
        return res.status(500).send('Unable to submit review')
    }
}


module.exports = {
    renderProfile,
    renderEditProfile,
    updateProfile,
    renderaddress,
    renderAddNewAddress,
    insertNewAddress,
    renderEditAddress,
    updateAddress,
    deleteAddress,

    cancelOrder,
    returnOrderRequest,
    renderOrderDetails,
    renderMyOrder,
    renderRefferal,
    renderCoupon,
    initiatePayment,
    verifyPayment,
    generateInvoice,
    addReview
};
